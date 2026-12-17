import { personalExpenseShare } from './expenseMath';
import { useMemo } from 'react';
import { useBudgetCategories } from './useBudgetCategories';
import { resolveBudgetAmounts } from './budgetAmounts';
import { useSplittyStore } from '../store/useSplittyStore';

export function useMonthSummary(currentDate: Date, monthKey: string) {
    const budgets = useSplittyStore(s => s.budgets);
    const expenses = useSplittyStore(s => s.expenses);
    const { categories, resolve } = useBudgetCategories();
    const hiddenIds = useSplittyStore(s => s.hiddenBudgetCategories);
    const hiddenBudgetCategories = useMemo(() => new Set(hiddenIds.map(id => resolve(id).id)), [hiddenIds, resolve]);
    const isRolloverEnabled = useSplittyStore(s => s.isRolloverEnabled);
    // ── Spending calculation ────────────────────────────────────────────────
    const { categorySpend, monthExpenses } = useMemo(() => {
        const spend: Record<string, number> = {};
        const startOfMonth = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1);
        const endOfMonth = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1);

        const monthExpenses = expenses.filter(expense => {
            const date = new Date(expense.date);
            if (!(date >= startOfMonth && date < endOfMonth)) return false;
            const categoryId = resolve(expense.category).id;
            if (hiddenBudgetCategories.has(categoryId)) return false;
            const share = personalExpenseShare(expense);
            if (share <= 0) return false;
            spend[categoryId] = (spend[categoryId] ?? 0) + share;
            return true;
        });

        return { categorySpend: spend, monthExpenses };
    }, [expenses, currentDate, hiddenBudgetCategories, resolve]);

    const currentBudget = useMemo(
        () => budgets.find(b => b.month === monthKey),
        [budgets, monthKey]
    );

    const budgetAmounts = useMemo(
        () => resolveBudgetAmounts(currentBudget?.categories, resolve),
        [currentBudget, resolve, categories]
    );

    // ── Rollover ────────────────────────────────────────────────────────────
    const rolloverData = useMemo(() => {
        if (!isRolloverEnabled) return {};
        const rolloverAmounts: Record<string, number> = {};
        const currentMonthStart = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1);

        budgets.forEach(b => {
            const budgetDate = new Date(`${b.month}-01T00:00:00`);
            if (budgetDate < currentMonthStart) {
                const startOfThatMonth = new Date(budgetDate.getFullYear(), budgetDate.getMonth(), 1);
                const endOfThatMonth = new Date(budgetDate.getFullYear(), budgetDate.getMonth() + 1, 1);
                const pastSpend: Record<string, number> = {};

                expenses
                    .filter(e => {
                        if (e.isSettlement) return false;
                        const eDate = new Date(e.date);
                        return eDate >= startOfThatMonth && eDate < endOfThatMonth;
                    })
                    .forEach(e => {
                        const myShare = personalExpenseShare(e);
                        if (myShare > 0) {
                            const resolvedCat = resolve(e.category);
                            pastSpend[resolvedCat.id] = (pastSpend[resolvedCat.id] || 0) + myShare;
                        }
                    });

                Object.entries(resolveBudgetAmounts(b.categories, resolve)).forEach(([resolvedCatId, budgetAmt]) => {
                    if (budgetAmt <= 0 || hiddenBudgetCategories.has(resolvedCatId)) return;
                    rolloverAmounts[resolvedCatId] = (rolloverAmounts[resolvedCatId] || 0) + (budgetAmt - (pastSpend[resolvedCatId] || 0));
                });
            }
        });
        return rolloverAmounts;
    }, [budgets, expenses, currentDate, isRolloverEnabled, hiddenBudgetCategories, resolve]);

    // ── Totals ──────────────────────────────────────────────────────────────
    const totalBudget = useMemo(() => categories.reduce((total, category) => {
        if (hiddenBudgetCategories.has(category.id)) return total;
        const planned = budgetAmounts[category.id] ?? category.defaultBudget ?? 0;
        return total + Math.max(0, planned + (rolloverData[category.id] ?? 0));
    }, 0), [budgetAmounts, categories, hiddenBudgetCategories, rolloverData]);

    const totalSpent = useMemo(
        () => Object.values(categorySpend).reduce((s, v) => s + v, 0),
        [categorySpend]
    );
    return { categories, resolve, hiddenBudgetCategories, currentBudget, budgetAmounts, categorySpend, monthExpenses, rolloverData, totalBudget, totalSpent };
}
