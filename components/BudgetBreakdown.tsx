import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BarChart2, ChevronLeft, ChevronRight, X } from 'lucide-react-native';
import type { ThemeColors } from '../constants/Colors';
import { budgetChartUsage } from '../lib/budgetAmounts';

type BudgetSlice = {
    id: string;
    label: string;
    color: string;
    planned: number;
    spent: number;
};

type Props = {
    visible: boolean;
    categories: readonly BudgetSlice[];
    month: string;
    colors: ThemeColors;
    bottomInset: number;
    formatAmount: (amount: number) => string;
    previousMonth: () => void;
    nextMonth: () => void;
    close: () => void;
    openCategory: (id: string) => void;
};

export function BudgetBreakdown({
    visible, categories, month, colors, bottomInset, formatAmount, previousMonth, nextMonth, close, openCategory,
}: Props) {
    const { bars, planned, spent, scale } = budgetChartUsage(categories);
    const balance = planned - spent;
    const summary = [
        { caption: 'Planned', amount: planned, color: colors.text },
        { caption: 'Spent', amount: spent, color: colors.primary },
        { caption: balance < 0 ? 'Over budget' : 'Remaining', amount: Math.abs(balance), color: balance < 0 ? colors.error : colors.text },
    ];

    return (
        <Modal
            visible={visible}
            animationType="slide"
            presentationStyle="pageSheet"
            onRequestClose={close}
        >
            <View style={[styles.page, { backgroundColor: colors.background }]} accessibilityViewIsModal>
                <View style={[styles.header, { borderBottomColor: colors.border }]}>
                    <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>Budget chart</Text>
                    <Pressable accessibilityRole="button" accessibilityLabel="Close budget chart" onPress={close} style={styles.control}>
                        <X color={colors.text} size={22} />
                    </Pressable>
                </View>
                <View style={[styles.monthNav, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                    <Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={previousMonth} style={styles.control}>
                        <ChevronLeft color={colors.primary} size={23} />
                    </Pressable>
                    <Text accessibilityLiveRegion="polite" style={[styles.month, { color: colors.text }]}>{month}</Text>
                    <Pressable accessibilityRole="button" accessibilityLabel="Next month" onPress={nextMonth} style={styles.control}>
                        <ChevronRight color={colors.primary} size={23} />
                    </Pressable>
                </View>

                <ScrollView
                    contentContainerStyle={[styles.scroll, { paddingBottom: Math.max(bottomInset, 18) + 12 }]}
                    showsVerticalScrollIndicator={false}
                >
                    {bars.length ? (
                        <View style={[styles.chart, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                            <View style={[styles.total, { borderBottomColor: colors.border }]}>
                                {summary.map(item => (
                                    <View key={item.caption} style={styles.summaryItem}>
                                        <Text style={[styles.caption, { color: colors.textSecondary }]}>{item.caption}</Text>
                                        <Text style={[styles.totalAmount, { color: item.color }]} numberOfLines={1} adjustsFontSizeToFit>
                                            {formatAmount(item.amount)}
                                        </Text>
                                    </View>
                                ))}
                            </View>
                            <View style={styles.bars}>
                                {bars.map(category => {
                                    const isOver = category.planned > 0 && category.spent > category.planned;
                                    const usage = category.planned > 0
                                        ? `${Math.round(category.spent / category.planned * 100).toLocaleString()}% used`
                                        : 'No budget set';
                                    const barColor = isOver ? colors.error : category.color;
                                    return (
                                        <Pressable
                                            key={category.id}
                                            accessibilityRole="button"
                                            accessibilityLabel={`${category.label}, ${formatAmount(category.spent)} spent, ${formatAmount(category.planned)} planned, ${usage}`}
                                            onPress={() => openCategory(category.id)}
                                            style={({ pressed }) => [styles.row, { opacity: pressed ? 0.65 : 1 }]}
                                        >
                                            <View style={styles.rowLabel}>
                                                <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>{category.label}</Text>
                                                <Text style={[styles.usage, { color: isOver ? colors.error : colors.textSecondary }]}>{usage}</Text>
                                                <ChevronRight size={14} color={colors.textSecondary} />
                                            </View>
                                            <UsageBar label="Planned" amount={category.planned} scale={scale} fill={colors.textSecondary} colors={colors} formatAmount={formatAmount} />
                                            <UsageBar label="Spent" amount={category.spent} scale={scale} fill={barColor} colors={colors} formatAmount={formatAmount} />
                                        </Pressable>
                                    );
                                })}
                            </View>
                        </View>
                    ) : (
                        <View style={[styles.empty, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                            <BarChart2 size={26} color={colors.primary} />
                            <Text style={[styles.emptyTitle, { color: colors.text }]}>No budget or spending this month</Text>
                            <Text style={[styles.caption, { color: colors.textSecondary }]}>Set a budget or record an expense to see usage here.</Text>
                        </View>
                    )}
                </ScrollView>
            </View>
        </Modal>
    );
}

function UsageBar({ label, amount, scale, fill, colors, formatAmount }: {
    label: string;
    amount: number;
    scale: number;
    fill: string;
    colors: ThemeColors;
    formatAmount: (amount: number) => string;
}) {
    return (
        <View style={styles.barLine}>
            <Text style={[styles.barLabel, { color: colors.textSecondary }]}>{label}</Text>
            <View style={[styles.track, { backgroundColor: colors.border }]}>
                <View style={[styles.fill, { width: `${amount / scale * 100}%`, backgroundColor: fill }]} />
            </View>
            <Text style={[styles.amount, { color: colors.text }]}>{formatAmount(amount)}</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    page: { flex: 1 },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 20, paddingRight: 12, paddingTop: 14, paddingBottom: 6, borderBottomWidth: StyleSheet.hairlineWidth },
    title: { fontSize: 23, fontWeight: '800' },
    control: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    monthNav: { marginHorizontal: 18, marginTop: 14, marginBottom: 10, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    month: { fontSize: 16, fontWeight: '700', flexShrink: 1, textAlign: 'center' },
    scroll: { paddingHorizontal: 18, paddingTop: 4 },
    chart: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth },
    total: { flexDirection: 'row', paddingHorizontal: 17, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, gap: 8 },
    summaryItem: { flex: 1, minWidth: 0, gap: 3 },
    caption: { fontSize: 13, lineHeight: 19, fontWeight: '500' },
    totalAmount: { fontSize: 22, fontWeight: '800', fontVariant: ['tabular-nums'] },
    bars: { paddingHorizontal: 17, paddingVertical: 8 },
    row: { minHeight: 82, justifyContent: 'center', gap: 7, paddingVertical: 8 },
    rowLabel: { flexDirection: 'row', alignItems: 'center', gap: 7 },
    name: { flex: 1, fontSize: 14, fontWeight: '600' },
    usage: { fontSize: 12, fontWeight: '600' },
    barLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    barLabel: { width: 52, fontSize: 12 },
    amount: { width: '28%', textAlign: 'right', fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
    track: { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden' },
    fill: { height: '100%', borderRadius: 4 },
    empty: { minHeight: 162, alignItems: 'center', justifyContent: 'center', gap: 7, padding: 18, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth },
    emptyTitle: { fontSize: 16, fontWeight: '700', textAlign: 'center' },
});
