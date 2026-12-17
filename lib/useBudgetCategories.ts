import { useMemo } from 'react';
import { useSplittyStore } from '../store/useSplittyStore';
import { groupBudgetCategories } from './budgetAmounts';

export function useBudgetCategories() {
    const categories = useSplittyStore(s => s.categories);
    const resolve = useSplittyStore(s => s.getCategoryById);
    return useMemo(() => groupBudgetCategories(categories, resolve), [categories, resolve]);
}
