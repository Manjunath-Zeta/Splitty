import { ScreenHeader } from '../components/ScreenHeader';
import React, { useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Eye, EyeOff, Sparkles, Trash2 } from 'lucide-react-native';
import { CategoryIcon } from '../components/CategoryIcon';
import { DraggableCategoryList } from '../components/DraggableCategoryList';
import { VibrantButton } from '../components/VibrantButton';
import { allocateBudget, parseBudgetTotal } from '../lib/allocateBudget';
import { useBudgetCategories } from '../lib/useBudgetCategories';
import { resolveBudgetAmounts } from '../lib/budgetAmounts';
import { Skeuomorphic } from '../constants/Colors';
import { useSplittyStore } from '../store/useSplittyStore';

export default function SetBudgetScreen() {
    const { month } = useLocalSearchParams<{ month: string }>();
    const now = new Date();
    const monthKey = month ?? `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    return <SafeAreaProvider><BudgetEditor key={monthKey} monthKey={monthKey} /></SafeAreaProvider>;
}

function BudgetEditor({ monthKey }: { monthKey: string }) {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const colors = useSplittyStore(s => s.colors);
    const currentBudget = useSplittyStore(s => s.budgets.find(budget => budget.month === monthKey));
    const saveMonthBudget = useSplittyStore(s => s.saveMonthBudget);
    const suggestMonthBudget = useSplittyStore(s => s.suggestMonthBudget);
    const getMonthBudgetHistory = useSplittyStore(s => s.getMonthBudgetHistory);
    const formatCurrency = useSplittyStore(s => s.formatCurrency);
    const getCurrencySymbol = useSplittyStore(s => s.getCurrencySymbol);
    const getCategoryById = useSplittyStore(s => s.getCategoryById);
    const { categories, resolve } = useBudgetCategories();
    const rawOrder = useSplittyStore(s => s.categoryOrder);
    const order = useMemo(() => [...new Set(rawOrder.map(id => resolve(id).id))], [rawOrder, resolve]);
    const setOrder = useSplittyStore(s => s.setCategoryOrder);
    const rawHiddenIds = useSplittyStore(s => s.hiddenBudgetCategories);
    const hiddenIds = useMemo(() => new Set(rawHiddenIds.map(id => resolve(id).id)), [rawHiddenIds, resolve]);
    const toggleVisibility = useSplittyStore(s => s.toggleCategoryBudgetVisibility);
    const design = useSplittyStore(s => s.designPreference);
    const appearance = useSplittyStore(s => s.appearance);
    const skeuo = Skeuomorphic[appearance === 'dark' ? 'dark' : 'light'];

    const [draft, setDraft] = useState<Record<string, string>>({});
    const [saving, setSaving] = useState(false);
    const [allocationInput, setAllocationInput] = useState('');
    const [allocationNote, setAllocationNote] = useState('');
    const [allocationError, setAllocationError] = useState('');
    const original = useMemo(() => ({
        ...Object.fromEntries(categories.map(category => [category.id, category.defaultBudget ?? 0])),
        ...resolveBudgetAmounts(currentBudget?.categories, resolve)
    }), [categories, currentBudget, resolve]);
    const orderedIds = useMemo(() => {
        const rank = new Map(order.map((id, index) => [id, index]));
        return categories.map(category => category.id).sort((a, b) =>
            (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity)
        );
    }, [categories, order]);
    const monthName = new Date(`${monthKey}-01T00:00:00`).toLocaleString(undefined, { month: 'long', year: 'numeric' });
    const valueFor = (id: string) => draft[id] ?? (original[id] > 0 ? String(original[id]) : '');
    const projected = orderedIds.reduce((sum, id) => hiddenIds.has(id) ? sum : sum + (Number(valueFor(id)) || 0), 0);
    const updateDraft = (id: string, value: string) => setDraft(previous => ({ ...previous, [id]: value }));

    const handleSmartAllocate = () => {
        const total = parseBudgetTotal(allocationInput);
        if (total === null) {
            setAllocationError('Enter a positive whole-number total, such as 20,000.');
            return;
        }
        const history = getMonthBudgetHistory(monthKey);
        const visible = orderedIds.filter(id => !hiddenIds.has(id));
        const suggestion = allocateBudget(total, visible.map(id => ({
            id,
            label: getCategoryById(id).label,
            planned: original[id] ?? 0,
            spent: history[id] ?? 0,
        })));
        if (!suggestion) {
            setAllocationError('Show at least one budget category to allocate a total.');
            return;
        }
        const basis = {
            spending: 'Based on your share of spending over the previous 3 months.',
            planned: 'Based on your existing budget proportions.',
            starter: 'Based on a starter split weighted toward essentials.',
        }[suggestion.basis];
        setAllocationError('');
        setAllocationNote(`${basis} Review or adjust the amounts before saving.`);
        setDraft(previous => ({
            ...previous,
            ...Object.fromEntries(Object.entries(suggestion.amounts).map(([id, amount]) => [id, amount ? String(amount) : '']))
        }));
    };

    const handleAutoFill = () => {
        const suggestions = Object.entries(suggestMonthBudget(monthKey))
            .filter(([id]) => orderedIds.includes(id) && !hiddenIds.has(id));
        if (!suggestions.length) {
            Alert.alert('No budget suggestions', 'There is no recent spending to use for your visible categories.');
            return;
        }
        setAllocationNote('');
        setDraft(previous => ({
            ...previous,
            ...Object.fromEntries(suggestions.map(([id, amount]) => [id, String(amount)]))
        }));
    };

    const handleSave = async () => {
        if (saving) return;
        const changes: Record<string, number> = {};
        for (const id of orderedIds) {
            const value = draft[id];
            if (value === undefined) continue;
            const amount = Number(value);
            if (!Number.isFinite(amount) || amount < 0) {
                Alert.alert('Invalid budget amount', `Check the amount for ${getCategoryById(id).label}.`);
                return;
            }
            if (amount !== (original[id] ?? 0)) changes[id] = amount;
        }

        setSaving(true);
        try {
            await saveMonthBudget(monthKey, changes);
            router.back();
        } catch {
            Alert.alert('Could not save budgets', 'Your edits are still here. Check your connection and try again.');
        } finally {
            setSaving(false);
        }
    };

    const currency = getCurrencySymbol();
    return (
        <KeyboardAvoidingView
            style={[styles.screen, { backgroundColor: colors.background }]}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
            <ScreenHeader title="Edit budgets" subtitle={monthName} close disabled={saving} />

            <DraggableCategoryList
                key={[...orderedIds].sort().join('|')}
                categoryIds={orderedIds}
                onOrderChange={setOrder}
                itemHeight={108}
                header={
                    <View style={styles.intro}>
                        <View style={[styles.allocateCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                            <Text style={[styles.label, { color: colors.text }]}>Smart allocation</Text>
                            <Text style={[styles.caption, { color: colors.textSecondary }]}>Enter a whole-number total to fill your visible categories.</Text>
                            <View style={styles.allocateRow}>
                                <View style={[styles.amount, styles.allocationAmount, { backgroundColor: colors.background, borderColor: colors.border }]}>
                                    <Text style={[styles.caption, { color: colors.textSecondary }]}>{currency}</Text>
                                    <TextInput
                                        accessibilityLabel="Monthly budget total"
                                        style={[styles.input, { color: colors.text }]}
                                        keyboardType="number-pad"
                                        placeholder="Total amount"
                                        placeholderTextColor={colors.textSecondary}
                                        value={allocationInput}
                                        editable={!saving}
                                        onChangeText={text => {
                                            setAllocationInput(text);
                                            setAllocationError('');
                                            setAllocationNote('');
                                        }}
                                    />
                                </View>
                                <Pressable
                                    accessibilityRole="button"
                                    disabled={saving}
                                    onPress={handleSmartAllocate}
                                    style={[styles.allocateButton, { backgroundColor: colors.primary + '18' }]}
                                >
                                    <Text style={[styles.label, { color: colors.primary }]}>Allocate</Text>
                                </Pressable>
                            </View>
                            {!!(allocationError || allocationNote) && (
                                <Text accessibilityLiveRegion="polite" style={[styles.caption, { color: allocationError ? colors.error : colors.textSecondary }]}>
                                    {allocationError || allocationNote}
                                </Text>
                            )}
                        </View>
                        <Pressable
                            accessibilityRole="button"
                            disabled={saving}
                            onPress={handleAutoFill}
                            style={[styles.suggestion, { backgroundColor: colors.primary + '12' }]}
                        >
                            <Sparkles size={18} color={colors.primary} />
                            <View style={styles.rowHeading}>
                                <Text style={[styles.label, { color: colors.primary }]}>Suggest amounts</Text>
                                <Text style={[styles.caption, { color: colors.textSecondary }]}>Based on the previous 3 months</Text>
                            </View>
                        </Pressable>
                    </View>
                }
                renderItemContent={id => {
                    const category = getCategoryById(id);
                    const hidden = hiddenIds.has(id);
                    const value = valueFor(id);
                    const canRemove = Number(value) > 0;

                    return (
                        <View style={[
                            styles.card,
                            { backgroundColor: colors.surface, borderColor: colors.border },
                            design === 'skeuomorphic' && skeuo.outset.light,
                        ]}>
                            <View style={styles.row}>
                                <View style={[styles.icon, { backgroundColor: category.color + '20' }]}>
                                    <CategoryIcon name={category.icon} color={category.color} size={18} />
                                </View>
                                <View style={styles.rowHeading}>
                                    <Text style={[styles.label, { color: colors.text }]} numberOfLines={1}>{category.label}</Text>
                                    {hidden && <Text style={[styles.caption, { color: colors.textSecondary }]}>Hidden from budget</Text>}
                                </View>
                                <Pressable
                                    accessibilityRole="button"
                                    accessibilityLabel={`${hidden ? 'Show' : 'Hide'} ${category.label} budget`}
                                    onPress={() => toggleVisibility(id)}
                                    disabled={saving}
                                    style={styles.action}
                                >
                                    {hidden ? <EyeOff size={19} color={colors.textSecondary} /> : <Eye size={19} color={colors.textSecondary} />}
                                </Pressable>
                                <Pressable
                                    accessibilityRole="button"
                                    accessibilityLabel={`Remove ${category.label} budget for ${monthName}`}
                                    disabled={saving || !canRemove}
                                    onPress={() => Alert.alert(
                                        `Remove ${category.label} budget?`,
                                        `This removes the planned amount for ${monthName} when you save. The category and its expenses stay in Splitty.`,
                                        [
                                            { text: 'Cancel', style: 'cancel' },
                                            { text: 'Remove', style: 'destructive', onPress: () => updateDraft(id, '') },
                                        ]
                                    )}
                                    style={[styles.action, !canRemove && styles.inactive]}
                                >
                                    <Trash2 size={17} color={canRemove ? colors.error : colors.textSecondary} />
                                </Pressable>
                            </View>
                            <View style={[styles.amount, { backgroundColor: colors.background, borderColor: colors.border }]}>
                                <Text style={[styles.caption, { color: colors.textSecondary }]}>{currency}</Text>
                                <TextInput
                                    accessibilityLabel={`${category.label} budget amount`}
                                    style={[styles.input, { color: hidden ? colors.textSecondary : colors.text }]}
                                    keyboardType="decimal-pad"
                                    placeholder="No budget"
                                    placeholderTextColor={colors.textSecondary}
                                    value={value}
                                    editable={!saving}
                                    onChangeText={text => {
                                        const normalized = text.replace(',', '.');
                                        if (/^\d*(?:\.\d{0,2})?$/.test(normalized)) updateDraft(id, normalized);
                                    }}
                                />
                            </View>
                        </View>
                    );
                }}
            />

            <View style={[styles.footer, { backgroundColor: colors.surface, borderTopColor: colors.border, paddingBottom: Math.max(insets.bottom, 14) }]}>
                <View style={styles.rowHeading}>
                    <Text style={[styles.caption, { color: colors.textSecondary }]}>Visible budget total</Text>
                    <Text style={[styles.total, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>{Number.isInteger(projected) ? currency + projected.toLocaleString() : formatCurrency(projected)}</Text>
                </View>
                <VibrantButton title={saving ? 'Saving…' : 'Save budget'} onPress={handleSave} disabled={saving} style={styles.save} />
            </View>
        </KeyboardAvoidingView>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1 },
    caption: { fontSize: 13, lineHeight: 17 },
    intro: { paddingTop: 16, paddingBottom: 14, gap: 10 },
    allocateCard: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 14, padding: 12, gap: 6 },
    allocateRow: { flexDirection: 'row', alignItems: 'stretch', gap: 8, marginTop: 4 },
    allocationAmount: { flex: 1 },
    allocateButton: { minHeight: 44, borderRadius: 10, paddingHorizontal: 14, justifyContent: 'center' },
    suggestion: { flexDirection: 'row', gap: 10, alignItems: 'center', borderRadius: 14, padding: 12 },
    card: { gap: 2, borderRadius: 15, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 10, paddingBottom: 9, paddingTop: 2 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    rowHeading: { flex: 1, minWidth: 0 },
    label: { fontSize: 15, fontWeight: '700' },
    icon: { width: 29, height: 29, borderRadius: 9, alignItems: 'center', justifyContent: 'center', marginRight: 4 },
    action: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    inactive: { opacity: 0.35 },
    amount: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 37, borderWidth: StyleSheet.hairlineWidth, borderRadius: 9, paddingHorizontal: 10 },
    input: { flex: 1, paddingVertical: 7, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
    footer: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
    total: { fontSize: 24, fontWeight: '700', fontVariant: ['tabular-nums'] },
    save: { paddingHorizontal: 20 },
});
