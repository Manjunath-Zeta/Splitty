import type { Expense, Friend, Group } from '../store/useSplittyStore';

type Split = Pick<Expense, 'amount' | 'splitType' | 'splitDetails' | 'splitWith' | 'payerId' | 'groupId' | 'isSettlement'>;

function cents(value: number) {
    const n = Math.round(value * 100);
    if (!Number.isSafeInteger(n) || n < 0 || Math.abs(n / 100 - value) > 1e-8)
        throw new Error('Use non-negative amounts with at most two decimal places.');
    return n;
}

// Freeze the membership and remainder allocation at save time.
export function prepareSplit(expense: Split, members?: string[]) {
    const total = cents(expense.amount);
    if (!total) throw new Error('Enter a positive amount.');
    const ids = [...new Set(['self', ...(members ?? expense.splitWith)])];
    if (!ids.includes(expense.payerId)) throw new Error('Select a payer in the split.');
    if (expense.groupId && ids.length < 2) throw new Error('Group members are unavailable. Refresh and try again.');
    const details: Record<string, number> = {};
    let sum = 0;
    ids.forEach((id, i) => {
        const share = expense.splitType === 'unequal'
            ? cents(expense.splitDetails?.[id] ?? 0)
            : Math.floor(total / ids.length) + Number(i < total % ids.length);
        details[id] = share / 100;
        sum += share;
    });
    if (sum !== total) throw new Error('The shares must add up exactly to the expense amount.');
    return { splitWith: ids.slice(1), splitDetails: details };
}

// Legacy group writes often contain just the payer. Only infer membership
// when the original equal split has no usable participant snapshot.
export function restoreSplit(e: Expense, members: string[] = []): Expense {
    const details = e.splitDetails ?? {};
    const keys = Object.keys(details);
    const incompleteGroup = e.groupId && !e.isSettlement && !e.splitWith.length && keys.length <= 1;
    if (e.splitType === 'unequal' && keys.length) {
        return { ...e, splitWith: keys.filter(id => id !== 'self') };
    }
    const ids = incompleteGroup ? members : [...e.splitWith, ...keys];
    const complete = !incompleteGroup && keys.length && ids.every(id => id in details)
        && Math.abs(Object.values(details).reduce((a, b) => a + b, 0) - e.amount) < 1e-8;
    if (complete) return { ...e, splitWith: keys.filter(id => id !== 'self') };
    if (e.splitType === 'unequal' || (incompleteGroup && !members.length)) return e;
    try {
        return { ...e, ...prepareSplit(e, [...ids, e.payerId]) };
    } catch {
        return e;
    }
}

export function personalExpenseShare(expense: Pick<Expense, 'amount' | 'splitDetails' | 'splitWith' | 'isSettlement'>) {
    if (expense.isSettlement) return 0;
    if (expense.splitDetails && Object.keys(expense.splitDetails).length) {
        return expense.splitDetails.self ?? 0;
    }
    return expense.amount / ((expense.splitWith?.length ?? 0) + 1);
}

export function memberBalances(expenses: Expense[]) {
    const net: Record<string, number> = {};
    for (const e of expenses) {
        const shares = e.splitDetails ?? {};
        if (e.payerId === 'self') {
            for (const [id, value] of Object.entries(shares)) {
                if (id !== 'self') net[id] = (net[id] ?? 0) + Math.round(value * 100);
            }
        } else {
            net[e.payerId] = (net[e.payerId] ?? 0) - Math.round((shares.self ?? 0) * 100);
        }
    }
    return Object.fromEntries(Object.entries(net).map(([id, value]) => [id, value / 100]));
}

export function calculateBalances(expenses: Expense[], friends: Friend[], groups: Group[]) {
    const net = memberBalances(expenses);
    const byGroup = new Map<string, Expense[]>();
    for (const e of expenses) {
        if (!e.groupId) continue;
        if (!byGroup.has(e.groupId)) byGroup.set(e.groupId, []);
        byGroup.get(e.groupId)!.push(e);
    }
    return {
        friends: friends.map(f => ({ ...f, balance: net[f.id] ?? 0 })),
        groups: groups.map(g => {
            const balances = memberBalances(byGroup.get(g.id) ?? []);
            return { ...g, balance: Object.values(balances).reduce((n, x) => n + Math.round(x * 100), 0) / 100 };
        })
    };
}
