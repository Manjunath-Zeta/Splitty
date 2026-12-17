import React, { useMemo } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { ArrowUpRight, ArrowDownRight, Banknote, Trash2, UserPlus } from 'lucide-react-native';
import { Image } from 'expo-image';
import { useSplittyStore, Expense } from '../../store/useSplittyStore';
import { Action, Ribbon, Surface, useDesign } from '../../components/Design';
import { InitialsAvatar } from '../../components/InitialsAvatar';
import { CategoryIcon } from '../../components/CategoryIcon';
import { useMonthSummary } from '../../lib/useMonthSummary';
import { memberBalances } from '../../lib/expenseMath';

const art: Record<string, string> = {
    Utensils: '🍜',
    Bus: '🚕',
    Home: '🏠',
    Wifi: '💡',
    Clapperboard: '🎬',
    ShoppingCart: '🛍️',
    HeartPulse: '🩺',
    Plane: '✈️',
    GraduationCap: '🎓',
    Gift: '🎁',
};

function Transaction({ expense: e, money }: { expense: Expense; money: (v: number) => string }) {
    const { colors, tactile } = useDesign();
    const router = useRouter();
    const category = useSplittyStore((s) => s.getCategoryById(e.category));
    const canDelete = useSplittyStore((s) => !e.createdBy || e.createdBy === s.session?.user.id);
    const payer =
        useSplittyStore((s) => s.friends.find((f) => f.id === e.payerId)?.name) ?? e.payerName ?? 'Someone';
    const delta = Object.values(memberBalances([e])).reduce((sum, n) => sum + n, 0);
    const remove = () =>
        Alert.alert('Delete expense?', e.description, [
            { text: 'Cancel', style: 'cancel' },
            {
                text: 'Delete',
                style: 'destructive',
                onPress: () => useSplittyStore.getState().deleteExpense(e.id),
            },
        ]);
    const row = (
        <Pressable
            accessibilityRole="button"
            onLongPress={canDelete ? remove : undefined}
            onPress={() => router.push({ pathname: '/add-expense', params: { id: e.id } })}
        >
            <Surface
                radius={15}
                style={[
                    styles.row,
                    {
                        gap: 12,
                        minHeight: 62,
                        paddingVertical: 9,
                        paddingHorizontal: tactile ? 10 : 0,
                        borderBottomWidth: tactile ? 1 : StyleSheet.hairlineWidth,
                        borderBottomColor: colors.border,
                    },
                ]}
            >
                <View
                    style={[
                        styles.icon,
                        { backgroundColor: (e.isSettlement ? colors.success : category.color) + '20' },
                    ]}
                >
                    {e.isSettlement ? (
                        <Banknote color={colors.success} />
                    ) : tactile && art[category.icon] ? (
                        <Text style={{ fontSize: 25 }}>{art[category.icon]}</Text>
                    ) : (
                        <CategoryIcon name={category.icon} size={21} color={category.color} />
                    )}
                </View>
                <View style={{ flex: 1, gap: 3 }}>
                    <Text numberOfLines={1} style={{ fontWeight: '600', fontSize: 16, color: colors.text }}>
                        {e.description}
                    </Text>
                    <Text numberOfLines={1} style={{ fontSize: 13, color: colors.textSecondary }}>
                        {e.payerId === 'self' ? 'You' : payer} paid · {money(e.amount)}
                    </Text>
                </View>
                <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[
                        styles.amount,
                        {
                            maxWidth: '38%',
                            fontSize: 17,
                            color:
                                e.isSettlement || !delta
                                    ? colors.textSecondary
                                    : delta > 0
                                      ? colors.success
                                      : colors.error,
                        },
                    ]}
                >
                    {e.isSettlement
                        ? 'Settled'
                        : delta === 0
                          ? '—'
                          : (delta > 0 ? '+' : '−') + money(Math.abs(delta))}
                </Text>
            </Surface>
        </Pressable>
    );
    if (!canDelete) return row;
    return (
        <Swipeable
            containerStyle={{ paddingBottom: tactile ? 6 : 0 }}
            renderRightActions={() => (
                <Pressable
                    accessibilityLabel="Delete expense"
                    onPress={remove}
                    style={{
                        width: 66,
                        backgroundColor: colors.error,
                        borderRadius: 14,
                        alignItems: 'center',
                        justifyContent: 'center',
                    }}
                >
                    <Trash2 color="white" size={22} />
                </Pressable>
            )}
        >
            {row}
        </Swipeable>
    );
}

export default function DashboardScreen() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { colors, tactile, dark } = useDesign();
    const friends = useSplittyStore((s) => s.friends);
    const expenses = useSplittyStore((s) => s.expenses);
    const profile = useSplittyStore((s) => s.userProfile);
    const currency = useSplittyStore((s) => s.currency);
    const [refreshing, setRefreshing] = React.useState(false);
    const now = new Date();
    const monthKey = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
    const month = useMemo(() => new Date(monthKey + '-01T12:00:00'), [monthKey]);
    const { totalSpent, totalBudget } = useMonthSummary(month, monthKey);
    const ratio = totalBudget > 0 ? totalSpent / totalBudget : 0;
    const balances = useMemo(() => Object.values(memberBalances(expenses)), [expenses]);
    const income = balances.reduce((total, balance) => total + Math.max(0, balance), 0);
    const debt = balances.reduce((total, balance) => total + Math.max(0, -balance), 0);
    const net = Math.round((income - debt) * 100) / 100;
    const money = useMemo(() => {
        const fmt = new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
            style: 'currency',
            currency,
            minimumFractionDigits: 0,
            maximumFractionDigits: 2,
        });
        return (v: number) => fmt.format(v);
    }, [currency]);
    const recent = useMemo(
        () =>
            expenses
                .filter((e) => !e.isPersonal)
                .slice()
                .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
                .slice(0, 5),
        [expenses],
    );
    const people = useMemo(
        () => [...friends].sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance)),
        [friends],
    );
    const first = profile.name.trim().split(/\s+/)[0];
    const greeting =
        now.getHours() < 12 ? 'Good morning' : now.getHours() < 18 ? 'Good afternoon' : 'Good evening';
    const title = [styles.title, { color: colors.text }];
    const muted = { color: colors.textSecondary };
    return (
        <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top }}>
            <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.page}
                refreshControl={
                    <RefreshControl
                        refreshing={refreshing}
                        tintColor={colors.primary}
                        onRefresh={async () => {
                            setRefreshing(true);
                            try {
                                await useSplittyStore.getState().fetchData();
                            } finally {
                                setRefreshing(false);
                            }
                        }}
                    />
                }
            >
                <View style={[styles.row, { gap: 9 }]}>
                    <Ribbon color={colors.primary} />
                    <Text
                        style={{
                            flex: 1,
                            color: colors.text,
                            fontSize: 25,
                            fontWeight: '800',
                            letterSpacing: -1,
                        }}
                    >
                        Splitty
                    </Text>
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Profile and settings"
                        onPress={() => router.push('/settings')}
                    >
                        <Surface
                            radius={22}
                            style={{
                                height: 44,
                                width: 44,
                                alignItems: 'center',
                                justifyContent: 'center',
                                backgroundColor: tactile ? colors.surface : colors.primary + '20',
                            }}
                        >
                            {profile.avatar ? (
                                <Image
                                    source={{ uri: profile.avatar }}
                                    style={{ width: 42, height: 42, borderRadius: 21 }}
                                />
                            ) : (
                                <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text }}>
                                    {profile.name
                                        .split(/\s+/)
                                        .map((s) => s[0])
                                        .join('')
                                        .slice(0, 2)
                                        .toUpperCase() || 'Me'}
                                </Text>
                            )}
                        </Surface>
                    </Pressable>
                </View>
                <Text style={[title, { fontSize: 22, marginVertical: 12 }]}>
                    {greeting}
                    {first ? ', ' + first : ''}
                </Text>
                <Surface
                    radius={25}
                    style={{ paddingHorizontal: tactile ? 17 : 0, paddingVertical: tactile ? 15 : 7 }}
                >
                    <Text
                        style={{
                            color: tactile ? colors.text : colors.textSecondary,
                            fontSize: 16,
                            fontWeight: '500',
                        }}
                    >
                        Net balance
                    </Text>
                    <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        style={[
                            styles.amount,
                            { fontSize: 43, letterSpacing: -1.6, color: colors.text, marginVertical: 6 },
                        ]}
                    >
                        {net > 0 ? '+' : ''}
                        {money(net)}
                    </Text>
                    <View
                        style={{
                            flexDirection: 'row',
                            paddingTop: 10,
                            borderTopWidth: tactile ? 1 : 0,
                            borderColor: dark ? '#FFFFFF30' : '#00000020',
                        }}
                    >
                        {['You are owed', 'You owe'].map((label, i) => {
                            const color = i ? colors.error : colors.success;
                            const Arrow = i ? ArrowDownRight : ArrowUpRight;
                            return (
                                <View
                                    key={label}
                                    style={[
                                        styles.row,
                                        {
                                            flex: 1,
                                            gap: 7,
                                            paddingLeft: i ? 12 : 0,
                                            borderLeftWidth: i ? 1 : 0,
                                            borderColor: dark ? '#FFFFFF30' : '#00000020',
                                        },
                                    ]}
                                >
                                    <View
                                        style={{
                                            padding: tactile ? 0 : 4,
                                            borderRadius: 8,
                                            backgroundColor: tactile ? 'transparent' : color + '16',
                                        }}
                                    >
                                        <Arrow size={20} color={color} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text
                                            numberOfLines={1}
                                            adjustsFontSizeToFit
                                            style={[muted, { fontSize: 13 }]}
                                        >
                                            {label}
                                        </Text>
                                        <Text
                                            numberOfLines={1}
                                            adjustsFontSizeToFit
                                            style={[styles.amount, { fontSize: 21, color }]}
                                        >
                                            {money(i ? debt : income)}
                                        </Text>
                                    </View>
                                </View>
                            );
                        })}
                    </View>
                </Surface>
                <View style={[styles.row, { gap: 10, marginVertical: 16 }]}>
                    <Action kind="activity" />
                    <Action kind="settle" />
                </View>
                <Pressable accessibilityRole="button" onPress={() => router.push('/budgets')}>
                    <Surface style={{ padding: tactile ? 14 : 0, paddingVertical: tactile ? 12 : 6, gap: 5 }}>
                        <Text style={{ fontSize: 15, fontWeight: '600', color: colors.text }}>
                            {month.toLocaleString('en', { month: 'long' })} spending
                        </Text>
                        <View style={styles.row}>
                            <Text
                                numberOfLines={1}
                                adjustsFontSizeToFit
                                style={[styles.amount, { fontSize: 19, color: colors.text, flex: 1 }]}
                            >
                                {money(totalSpent)}
                                {totalBudget > 0 && (
                                    <Text style={[muted, { fontWeight: '400' }]}>
                                        {' '}
                                        of {money(totalBudget)}
                                    </Text>
                                )}
                            </Text>
                            <Text
                                style={{
                                    fontWeight: '600',
                                    color: ratio > 1 ? colors.error : colors.primary,
                                }}
                            >
                                {totalBudget > 0 ? Math.round(100 * ratio) + '%' : 'Set budget ›'}
                            </Text>
                        </View>
                        {totalBudget > 0 && (
                            <View
                                style={{
                                    height: 11,
                                    marginTop: 5,
                                    borderRadius: 8,
                                    backgroundColor: dark ? '#FFFFFF22' : '#00000012',
                                }}
                            >
                                <View
                                    style={{
                                        width: (Math.min(100, Math.max(0, ratio * 100)) +
                                            '%') as `${number}%`,
                                        height: 11,
                                        borderRadius: 8,
                                        backgroundColor: ratio > 1 ? colors.error : colors.primary,
                                    }}
                                />
                            </View>
                        )}
                    </Surface>
                </Pressable>
                <View style={[styles.row, styles.section]}>
                    <Text style={title}>People</Text>
                    <Pressable
                        accessibilityLabel="Open friends"
                        accessibilityRole="button"
                        onPress={() => router.push('/friends')}
                        hitSlop={8}
                    >
                        <UserPlus size={21} color={colors.primary} />
                    </Pressable>
                </View>
                {people.length ? (
                    <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={{ gap: 12, paddingVertical: 4 }}
                    >
                        {people.map((f) => (
                            <Pressable
                                key={f.id}
                                accessibilityRole="button"
                                onPress={() =>
                                    router.push({ pathname: '/friend-details/[id]', params: { id: f.id } })
                                }
                                style={{ width: 76, alignItems: 'center', gap: 5 }}
                            >
                                <Surface radius={34} style={{ padding: tactile ? 2 : 0 }}>
                                    <InitialsAvatar name={f.name} size={60} avatarUrl={f.avatarUrl} />
                                </Surface>
                                <Text
                                    numberOfLines={1}
                                    style={{ fontSize: 14, fontWeight: '600', color: colors.text }}
                                >
                                    {f.name.split(' ')[0]}
                                </Text>
                                {f.balance !== 0 && (
                                    <Text
                                        numberOfLines={1}
                                        adjustsFontSizeToFit
                                        style={{
                                            fontSize: 12,
                                            color: f.balance > 0 ? colors.success : colors.error,
                                        }}
                                    >
                                        {f.balance > 0 ? '+' : ''}
                                        {money(f.balance)}
                                    </Text>
                                )}
                            </Pressable>
                        ))}
                    </ScrollView>
                ) : (
                    <Pressable onPress={() => router.push('/friends')}>
                        <Text style={muted}>Add a friend to start splitting expenses.</Text>
                    </Pressable>
                )}
                <View style={[styles.row, styles.section]}>
                    <Text style={title}>Recent activity</Text>
                    <Pressable onPress={() => router.push('/activity')} hitSlop={10}>
                        <Text style={{ fontWeight: '600', fontSize: 15, color: colors.primary }}>
                            See all
                        </Text>
                    </Pressable>
                </View>
                <View style={{ gap: tactile ? 5 : 0 }}>
                    {recent.map((e) => (
                        <Transaction key={e.id} expense={e} money={money} />
                    ))}
                    {!recent.length && (
                        <Text style={muted}>Shared expenses and settlements will appear here.</Text>
                    )}
                </View>
            </ScrollView>
        </View>
    );
}
const styles = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    page: {
        paddingHorizontal: 18,
        paddingTop: 6,
        paddingBottom: 36,
        maxWidth: 670,
        width: '100%',
        alignSelf: 'center',
    },
    title: { fontWeight: '700', fontSize: 21, letterSpacing: -0.55 },
    section: { marginTop: 22, marginBottom: 12 },
    amount: { fontWeight: '700', fontVariant: ['tabular-nums'] },
    icon: { width: 41, height: 41, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
