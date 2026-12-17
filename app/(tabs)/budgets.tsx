import { useMonthSummary } from '../../lib/useMonthSummary';
import React, { useState, useMemo } from 'react';
import {
    View, Text, StyleSheet, ScrollView,
    Pressable
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, ChevronRight, BarChart2 } from 'lucide-react-native';
import { useSplittyStore } from '../../store/useSplittyStore';
import { BudgetBreakdown } from '../../components/BudgetBreakdown';
import { CategoryIcon } from '../../components/CategoryIcon';
import { Skeuomorphic, type ThemeColors } from '../../constants/Colors';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import Animated, {
    useSharedValue, useAnimatedProps, withTiming, Easing, withDelay
} from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

// ─── Mini Ring Chart for category tiles ──────────────────────────────────────
const RingChart = ({
    percentage, color, ringBgColor, size = 68, strokeWidth = 6, index = 0
}: {
    percentage: number; color: string; ringBgColor: string; size?: number; strokeWidth?: number; index?: number;
}) => {
    const radius = (size - strokeWidth) / 2;
    const circumference = radius * 2 * Math.PI;
    const offset = circumference - (Math.min(percentage, 100) / 100) * circumference;

    const animatedOffset = useSharedValue(circumference);
    React.useEffect(() => {
        animatedOffset.value = withDelay(
            index * 80,
            withTiming(offset, { duration: 900, easing: Easing.out(Easing.cubic) })
        );
    }, [offset, index]);

    const animatedProps = useAnimatedProps(() => ({ strokeDashoffset: animatedOffset.value }));

    return (
        <Svg width={size} height={size}>
            <Circle
                cx={size / 2} cy={size / 2} r={radius}
                stroke={ringBgColor} fill="none" strokeWidth={strokeWidth}
            />
            <AnimatedCircle
                cx={size / 2} cy={size / 2} r={radius}
                stroke={color} fill="none" strokeWidth={strokeWidth}
                strokeLinecap="round"
                strokeDasharray={`${circumference} ${circumference}`}
                animatedProps={animatedProps}
                rotation="-90" origin={`${size / 2}, ${size / 2}`}
            />
        </Svg>
    );
};

// ─── Category Tile ────────────────────────────────────────────────────────────
type BudgetCategoryRow = {
    categoryId: string;
    spent: number;
    limit: number;
    percentage: number;
};

function CategoryRow({ item, index, monthKey, colors }: {
    item: BudgetCategoryRow;
    index: number;
    monthKey: string;
    colors: ThemeColors;
}) {
    const router = useRouter();
    const category = useSplittyStore(s => s.getCategoryById)(item.categoryId);
    const formatCurrency = useSplittyStore(s => s.formatCurrency);
    const currency = useSplittyStore(s => s.getCurrencySymbol());
    const formattedLimit = Number.isInteger(item.limit) ? currency + item.limit.toLocaleString() : formatCurrency(item.limit);
    const progressColor = item.limit > 0 && item.spent > item.limit ? colors.error : category.color;

    return (
        <Pressable
            accessibilityRole="button"
            style={({ pressed }) => [
                styles.categoryRow,
                { backgroundColor: colors.surface, borderColor: colors.border, opacity: pressed ? 0.75 : 1 }
            ]}
            onPress={() => router.push(`/budget-category/${monthKey}/${item.categoryId}`)}
        >
            <View style={styles.ringWrapper}>
                <RingChart percentage={item.percentage} color={progressColor} ringBgColor={colors.border} size={42} strokeWidth={4} index={index} />
                <View style={styles.ringIconOverlay}>
                    <CategoryIcon name={category.icon} size={17} color={category.color} />
                </View>
            </View>
            <View style={styles.categoryMeta}>
                <Text style={[styles.categoryName, { color: colors.text }]}>{category.label}</Text>
                <Text style={[styles.categoryCaption, { color: colors.textSecondary }]}>
                    {item.limit > 0 ? `of ${formattedLimit} budgeted` : 'No budget set'}
                </Text>
            </View>
            <Text style={[styles.categoryAmount, { color: progressColor }]}>{formatCurrency(item.spent)}</Text>
            <ChevronRight size={16} color={colors.textSecondary} />
        </Pressable>
    );
}

// ─── Transaction Row ──────────────────────────────────────────────────────────
const TransactionRow = ({ expense, colors, isDarkMode }: { expense: any; colors: any; isDarkMode: boolean }) => {
    const getCategoryById = useSplittyStore(s => s.getCategoryById);
    const formatCurrency = useSplittyStore(s => s.formatCurrency);
    const catData = getCategoryById(expense.category);

    let myShare = 0;
    if (expense.splitDetails && Object.keys(expense.splitDetails).length) {
        myShare = expense.splitDetails['self'] || 0;
    } else {
        const totalPeople = (expense.splitWith?.length || 0) + 1;
        myShare = expense.amount / totalPeople;
    }

    const dateLabel = (() => {
        const d = new Date(expense.date);
        const today = new Date();
        const yesterday = new Date(today);
        yesterday.setDate(today.getDate() - 1);
        if (d.toDateString() === today.toDateString()) return 'Today';
        if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
        return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    })();

    return (
        <View style={styles.txRow}>
            <View style={[styles.txIconPill, { backgroundColor: isDarkMode ? catData.color + '25' : catData.color + '15' }]}>
                <CategoryIcon name={catData.icon} size={20} color={catData.color} />
            </View>
            <View style={styles.txMeta}>
                <Text style={[styles.txDesc, { color: colors.text }]} numberOfLines={1}>{expense.description}</Text>
                <Text style={[styles.txSub, { color: colors.textSecondary }]}>{catData.label} · {dateLabel}</Text>
            </View>
            <Text style={[styles.txAmount, { color: colors.error }]}>-{formatCurrency(myShare)}</Text>
        </View>
    );
};

// ─── Main Screen ──────────────────────────────────────────────────────────────
export default function BudgetsScreen() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const colors = useSplittyStore(s => s.colors);
    const isDarkMode = useSplittyStore(s => s.isDarkMode);
    const formatCurrency = useSplittyStore(s => s.formatCurrency);
    const currency = useSplittyStore(s => s.getCurrencySymbol());
    const categoryOrder = useSplittyStore(s => s.categoryOrder);
    const designPreference = useSplittyStore(s => s.designPreference);
    const [currentDate, setCurrentDate] = useState(new Date());
    const [showBudgetChart, setShowBudgetChart] = useState(false);

    const monthKey = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}`;
    const monthName = currentDate.toLocaleString('default', { month: 'long', year: 'numeric' });

    const handlePrevMonth = () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1));
    };
    const handleNextMonth = () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1));
    };

    const { categories, resolve, hiddenBudgetCategories, budgetAmounts, categorySpend, monthExpenses, rolloverData, totalBudget, totalSpent } = useMonthSummary(currentDate, monthKey);
    const formattedBudget = Number.isInteger(totalBudget) && totalBudget >= 0 ? currency + totalBudget.toLocaleString() : formatCurrency(totalBudget);
    const balance = totalBudget - totalSpent;
    const remaining = Math.abs(balance);
    const balanceLabel = balance < 0 ? 'Over budget' : 'Remaining';

    const activeCategories = useMemo(() => {
        const rank = new Map([...new Set(categoryOrder.map(id => resolve(id).id))].map((id, index) => [id, index]));
        return categories.flatMap(category => {
            const categoryId = category.id;
            if (hiddenBudgetCategories.has(categoryId)) return [];
            const spent = categorySpend[categoryId] ?? 0;
            const budget = budgetAmounts[categoryId] ?? category.defaultBudget ?? 0;
            const limit = Math.max(0, budget + (rolloverData[categoryId] ?? 0));
            if (spent === 0 && budget === 0 && limit === 0) return [];
            return [{ categoryId, spent, limit, percentage: limit > 0 ? Math.min((spent / limit) * 100, 100) : 0 }];
        }).sort((a, b) => (rank.get(a.categoryId) ?? Infinity) - (rank.get(b.categoryId) ?? Infinity) || b.spent - a.spent);
    }, [categorySpend, budgetAmounts, categories, categoryOrder, hiddenBudgetCategories, rolloverData, resolve]);

    // ── Recent transactions (last 5) ────────────────────────────────────────
    const recentTransactions = useMemo(
        () => [...monthExpenses]
            .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
            .slice(0, 5),
        [monthExpenses]
    );

    const chartCategories = categories.filter(category => !hiddenBudgetCategories.has(category.id)).map(category => ({
        id: category.id,
        label: category.label,
        color: category.color,
        planned: Math.max(0, (budgetAmounts[category.id] ?? category.defaultBudget ?? 0) + (rolloverData[category.id] ?? 0)),
        spent: categorySpend[category.id] ?? 0,
    }));
    const chartButton = (tactile: boolean) => (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel="Budget vs. spent"
            accessibilityHint="Opens the monthly spending chart"
            onPress={() => setShowBudgetChart(true)}
            style={[styles.heroChartButton, tactile && { backgroundColor: colors.primary + '20' }]}
        >
            <BarChart2 color={tactile ? colors.primary : '#FFFFFF'} size={17} />
            <Text style={[styles.heroChartLabel, { color: tactile ? colors.primary : '#FFFFFF' }]}>
                Budget vs. spent
            </Text>
        </Pressable>
    );

    return (
        <View style={[styles.safe, { backgroundColor: designPreference === 'skeuomorphic' ? (isDarkMode ? Skeuomorphic.dark.background : Skeuomorphic.light.background) : colors.background, paddingTop: insets.top }]}>
            {/* ── Month Navigator ── */}
            <View style={styles.header}>
                <Pressable onPress={handlePrevMonth} style={styles.navBtn}>
                    <ChevronLeft color={colors.text} size={22} />
                </Pressable>
                <Text style={[styles.headerTitle, { color: colors.text }]}>{monthName}</Text>
                <Pressable onPress={handleNextMonth} style={styles.navBtn}>
                    <ChevronRight color={colors.text} size={22} />
                </Pressable>
            </View>

            <ScrollView
                contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + 120 }]}
                showsVerticalScrollIndicator={false}
            >
                {/* ── Hero Card ── */}
                {designPreference === 'skeuomorphic' ? (
                    <View style={[styles.skeuoHeroWrapper, (isDarkMode ? Skeuomorphic.dark.outset.light : Skeuomorphic.light.outset.light)]}>
                        <View style={[styles.skeuoHeroInner, (isDarkMode ? Skeuomorphic.dark.outset.dark : Skeuomorphic.light.outset.dark)]}>
                            <LinearGradient
                                colors={isDarkMode ? Skeuomorphic.dark.surfaceGradient : Skeuomorphic.light.surfaceGradient}
                                style={styles.heroCard}
                                start={{ x: 0, y: 0 }}
                                end={{ x: 1, y: 1 }}
                            >
                                <View style={styles.heroTop}>
                                    <Text style={[styles.heroLabel, { color: colors.textSecondary }]}>Total Budget</Text>
                                    {chartButton(true)}
                                </View>
                                <Text style={[styles.heroAmount, { color: colors.text }]}>{formattedBudget}</Text>

                                <View style={styles.heroSubRow}>
                                    <View style={styles.heroSubCard}>
                                        <Text style={[styles.heroSubLabel, { color: colors.textSecondary }]}>Spent this month</Text>
                                        <View style={[styles.skeuoSubPill, (isDarkMode ? Skeuomorphic.dark.inset.dark : Skeuomorphic.light.inset.dark)]}>
                                            <View style={[styles.skeuoSubPillInner, (isDarkMode ? Skeuomorphic.dark.inset.light : Skeuomorphic.light.inset.light)]}>
                                                <Text style={[styles.heroSubValue, { color: colors.primary }]}>{formatCurrency(totalSpent)}</Text>
                                            </View>
                                        </View>
                                    </View>
                                    <View style={[styles.heroSubCard, { alignItems: 'flex-end' }]}>
                                        <Text style={[styles.heroSubLabel, { color: colors.textSecondary }]}>{balanceLabel}</Text>
                                        <View style={[styles.skeuoSubPill, (isDarkMode ? Skeuomorphic.dark.inset.dark : Skeuomorphic.light.inset.dark)]}>
                                            <View style={[styles.skeuoSubPillInner, (isDarkMode ? Skeuomorphic.dark.inset.light : Skeuomorphic.light.inset.light)]}>
                                                <Text style={[styles.heroSubValue, { color: colors.text }]}>
                                                    {formatCurrency(remaining)}
                                                </Text>
                                            </View>
                                        </View>
                                    </View>
                                </View>
                            </LinearGradient>
                        </View>
                    </View>
                ) : (
                    <View style={[styles.heroCard, { backgroundColor: isDarkMode ? '#1E40AF' : colors.primary }]}>
                        <View style={styles.heroTop}>
                            <Text style={styles.heroLabel}>Total Budget</Text>
                            {chartButton(false)}
                        </View>
                        <Text style={styles.heroAmount}>{formattedBudget}</Text>


                        <View style={styles.heroSubRow}>
                            <View style={styles.heroSubCard}>
                                <Text style={styles.heroSubLabel}>Spent this month</Text>
                                <View style={styles.heroSubPill}>
                                    <Text style={styles.heroSubValue}>{formatCurrency(totalSpent)}</Text>
                                </View>
                            </View>
                            <View style={[styles.heroSubCard, { alignItems: 'flex-end' }]}>
                                <Text style={styles.heroSubLabel}>{balanceLabel}</Text>
                                <View style={[styles.heroSubPill, styles.heroSubPillRight]}>
                                    <Text style={styles.heroSubValue}>
                                        {formatCurrency(remaining)}
                                    </Text>
                                </View>
                            </View>
                        </View>
                    </View>
                )}

                {/* ── Budget Categories ── */}
                <View style={styles.section}>
                    <View style={styles.sectionHeader}>
                        <Text style={[styles.sectionTitle, { color: colors.text }]}>Budget Categories</Text>
                        <Pressable onPress={() => router.push({ pathname: '/set-budget', params: { month: monthKey } })}>
                            <Text style={[styles.sectionLink, { color: colors.primary }]}>Edit Budget</Text>
                        </Pressable>
                    </View>

                    {activeCategories.length > 0 ? (
                        <View style={styles.categoryList}>
                            {activeCategories.map((item, index) => (
                                <CategoryRow key={item.categoryId} item={item} index={index} monthKey={monthKey} colors={colors} />
                            ))}
                        </View>
                    ) : (
                        <Pressable
                            style={[styles.emptyCategories, { backgroundColor: colors.surface, borderColor: colors.border }]}
                            onPress={() => router.push({ pathname: '/set-budget', params: { month: monthKey } })}
                        >
                            <Text style={[styles.emptyCatText, { color: colors.primary }]}>Tap to set a budget →</Text>
                        </Pressable>
                    )}
                </View>

                {/* ── Recent Transactions ── */}
                {recentTransactions.length > 0 && (
                    <View style={styles.section}>
                        <View style={styles.sectionHeader}>
                            <Text style={[styles.sectionTitle, { color: colors.text }]}>Recent Transactions</Text>
                            <Pressable onPress={() => router.push('/activity')}>
                                <Text style={[styles.sectionLink, { color: colors.primary }]}>View All</Text>
                            </Pressable>
                        </View>

                        {designPreference === 'skeuomorphic' ? (
                            <View style={[styles.skeuoHeroWrapper, (isDarkMode ? Skeuomorphic.dark.outset.light : Skeuomorphic.light.outset.light)]}>
                                <View style={[styles.skeuoHeroInner, (isDarkMode ? Skeuomorphic.dark.outset.dark : Skeuomorphic.light.outset.dark)]}>
                                    <View style={[styles.txCard, { backgroundColor: 'transparent', borderColor: 'transparent', borderWidth: 0 }]}>
                                        {recentTransactions.map((expense, idx) => (
                                            <React.Fragment key={expense.id}>
                                                <TransactionRow expense={expense} colors={colors} isDarkMode={isDarkMode} />
                                                {idx < recentTransactions.length - 1 && (
                                                    <View style={[styles.txDivider, { backgroundColor: colors.border }]} />
                                                )}
                                            </React.Fragment>
                                        ))}
                                    </View>
                                </View>
                            </View>
                        ) : (
                            <View style={[styles.txCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                                {recentTransactions.map((expense, idx) => (
                                    <React.Fragment key={expense.id}>
                                        <TransactionRow expense={expense} colors={colors} isDarkMode={isDarkMode} />
                                        {idx < recentTransactions.length - 1 && (
                                            <View style={[styles.txDivider, { backgroundColor: colors.border }]} />
                                        )}
                                    </React.Fragment>
                                ))}
                            </View>
                        )}
                    </View>
                )}

                <View style={{ height: 48 }} />
            </ScrollView>
            <BudgetBreakdown
                visible={showBudgetChart}
                categories={chartCategories}
                month={monthName}
                colors={colors}
                bottomInset={insets.bottom}
                formatAmount={amount => Number.isInteger(amount) ? currency + amount.toLocaleString() : formatCurrency(amount)}
                previousMonth={handlePrevMonth}
                nextMonth={handleNextMonth}
                close={() => setShowBudgetChart(false)}
                openCategory={id => {
                    setShowBudgetChart(false);
                    router.push(`/budget-category/${monthKey}/${id}`);
                }}
            />
        </View>
    );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
    safe: { flex: 1 },

    header: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
        paddingHorizontal: 20, paddingVertical: 12,
    },
    headerTitle: { fontSize: 17, fontWeight: '700', letterSpacing: 0.2 },
    navBtn: { padding: 8 },

    scroll: { paddingHorizontal: 18, paddingTop: 6 },

    // Hero card
    heroCard: {
        borderRadius: 24, padding: 24, paddingBottom: 32, marginBottom: 28,
        shadowColor: 'rgba(0,0,0,0.3)', shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.3, shadowRadius: 15, elevation: 8,
    },
    heroTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 6 },
    heroLabel: { fontSize: 13, color: 'rgba(255,255,255,0.85)', fontWeight: '500', letterSpacing: 0.3 },
    heroChartButton: {
        minHeight: 44, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 8, gap: 6,
        backgroundColor: 'rgba(255,255,255,0.2)', flexDirection: 'row', alignItems: 'center', maxWidth: '100%',
    },
    heroChartLabel: { flexShrink: 1, fontSize: 12, fontWeight: '700' },
    heroAmount: { fontSize: 44, fontWeight: '800', color: '#FFFFFF', letterSpacing: -0.5, marginBottom: 12 },
    heroSubRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 },
    heroSubCard: { flex: 1 },
    heroSubLabel: { fontSize: 11, color: 'rgba(255,255,255,0.7)', fontWeight: '700', letterSpacing: 0.8, marginBottom: 8, paddingLeft: 4 },
    heroSubPill: {
        backgroundColor: 'rgba(255,255,255,0.15)',
        paddingVertical: 12,
        paddingHorizontal: 16,
        borderRadius: 12,
        alignSelf: 'flex-start',
        minWidth: 120
    },
    heroSubPillRight: {
        alignSelf: 'flex-end',
        alignItems: 'flex-end',
    },
    heroSubValue: { fontSize: 20, fontWeight: '800', color: '#FFFFFF' },

    // Skeuomorphic
    skeuoHeroWrapper: {
        borderRadius: 24,
        marginBottom: 28,
    },
    skeuoHeroInner: {
        borderRadius: 24,
    },
    skeuoSubPill: {
        borderRadius: 24,
        backgroundColor: 'transparent',
        alignSelf: 'flex-start',
        minWidth: 120
    },
    skeuoSubPillInner: {
        borderRadius: 24,
        paddingVertical: 12,
        paddingHorizontal: 16,
    },
    // Section
    section: { marginBottom: 24 },
    sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
    sectionTitle: { fontSize: 20, fontWeight: '700' },
    sectionLink: { fontSize: 14, fontWeight: '600' },

    categoryList: { gap: 8 },
    categoryRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth },
    categoryMeta: { flex: 1, minWidth: 0 },
    categoryName: { fontSize: 15, fontWeight: '700' },
    categoryCaption: { fontSize: 12, marginTop: 2 },
    categoryAmount: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
    ringWrapper: { width: 42, height: 42, justifyContent: 'center', alignItems: 'center' },
    ringIconOverlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },

    emptyCategories: {
        borderRadius: 18, padding: 24,
        alignItems: 'center', borderWidth: 1,
    },
    emptyCatText: { fontWeight: '600', fontSize: 15 },

    // Transaction card
    txCard: {
        borderRadius: 24,
        borderWidth: 1,
        overflow: 'hidden',
    },
    txRow: {
        flexDirection: 'row', alignItems: 'center',
        paddingHorizontal: 16, paddingVertical: 14,
    },
    txIconPill: {
        width: 42, height: 42, borderRadius: 13,
        justifyContent: 'center', alignItems: 'center', marginRight: 12,
    },
    txMeta: { flex: 1 },
    txDesc: { fontSize: 15, fontWeight: '600', marginBottom: 3 },
    txSub: { fontSize: 12, fontWeight: '500' },
    txAmount: { fontSize: 15, fontWeight: '700' },
    txDivider: { height: 1, marginHorizontal: 16 },
});
