export type EntryKind = 'purchase' | 'payment' | 'refund';

export function minorUnits(value: string): number | null {
    const input = value.trim();
    if (!/^\d+(?:\.\d{1,2})?$/.test(input)) return null;
    const [whole, fraction = ''] = input.split('.');
    const amount = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
    return Number.isSafeInteger(amount) && amount <= 100_000_000_000 ? amount : null;
}

export function localDate(date = new Date()) {
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
        .map((value, index) => String(value).padStart(index ? 2 : 4, '0')).join('-');
}

export function validDate(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + 'T12:00:00');
    return Number.isFinite(date.getTime()) && localDate(date) === value;
}

export function nextMonthlyDate(day: number, today = new Date()) {
    const dateInMonth = (offset: number) => {
        const last = new Date(today.getFullYear(), today.getMonth() + offset + 1, 0).getDate();
        return localDate(new Date(today.getFullYear(), today.getMonth() + offset, Math.min(day, last)));
    };
    const current = dateInMonth(0);
    return current >= localDate(today) ? current : dateInMonth(1);
}

export function followingRenewal(date: string, months: number) {
    const [year, month, day] = date.split('-').map(Number);
    const last = new Date(year, month - 1 + months + 1, 0).getDate();
    return localDate(new Date(year, month - 1 + months, Math.min(day, last)));
}

export function cardTotals(limit: number, openingBalance: number, entries: { kind: EntryKind; amount: number }[]) {
    let purchases = 0;
    let balance = openingBalance;
    for (const entry of entries) {
        if (entry.kind === 'purchase') {
            purchases += entry.amount;
            balance += entry.amount;
        } else {
            balance -= entry.amount;
        }
    }
    return { purchases, balance, available: Math.max(0, limit - Math.max(0, balance)) };
}

export function walletLabel(value: string) {
    const label = value.trim();
    return label.length > 0 && label.length <= 60 && !/\d(?:[ -]*\d){11}/.test(label);
}
