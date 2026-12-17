// Prefer a month-specific amount written with the current category ID over legacy aliases.
export function resolveBudgetAmounts(
    amounts: Record<string, number> | undefined,
    resolveCategory: (id: string) => { id: string },
) {
    const resolved: Record<string, number> = {};
    const currentIds = new Set<string>();
    for (const [id, amount] of Object.entries(amounts ?? {})) {
        const categoryId = resolveCategory(id).id;
        if (id === categoryId) {
            currentIds.add(categoryId);
            resolved[categoryId] = amount;
        } else if (!currentIds.has(categoryId)) {
            resolved[categoryId] = amount;
        }
    }
    return resolved;
}

export function groupBudgetCategories<T extends { id: string; label: string; defaultBudget?: number }>(
    categories: readonly T[],
    resolveLegacy: (id: string) => T | undefined,
) {
    const byLabel = new Map<string, T>();
    const byId = new Map<string, string>();
    for (const category of categories) {
        const label = category.label.trim().replace(/\s+/g, ' ').toLowerCase();
        const first = byLabel.get(label);
        if (!first) {
            byLabel.set(label, category);
        } else if (!(first.defaultBudget && first.defaultBudget > 0) && (category.defaultBudget ?? 0) > 0) {
            byLabel.set(label, { ...first, defaultBudget: category.defaultBudget });
        }
        byId.set(category.id, first?.id ?? category.id);
    }
    return {
        categories: [...byLabel.values()],
        resolve(id: string) {
            const match = byId.get(id) ?? resolveLegacy(id)?.id ?? id;
            return { id: byId.get(match) ?? match };
        },
    };
}

export function budgetChartUsage<T extends { planned: number; spent: number }>(categories: readonly T[]) {
    const validAmount = (amount: number) => Number.isFinite(amount) && amount > 0 ? amount : 0;
    const bars = categories
        .map(category => ({ ...category, planned: validAmount(category.planned), spent: validAmount(category.spent) }))
        .filter(category => category.planned > 0 || category.spent > 0)
        .sort((a, b) => Math.max(b.planned, b.spent) - Math.max(a.planned, a.spent));

    return {
        bars,
        planned: bars.reduce((sum, category) => sum + category.planned, 0),
        spent: bars.reduce((sum, category) => sum + category.spent, 0),
        scale: bars.length ? Math.max(bars[0].planned, bars[0].spent) : 1,
    };
}
