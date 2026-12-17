type BudgetBucket = { id: string; label: string; planned: number; spent: number };

const starterWeights: Readonly<Record<string, number>> = {
    housing: 30,
    'food & drink': 20,
    transport: 12,
    utilities: 10,
    health: 7,
    general: 5,
    education: 4,
    shopping: 4,
    entertainment: 3,
    travel: 3,
    gifts: 2,
};

function positive(value: number) {
    return Number.isFinite(value) && value > 0 ? value : 0;
}

export function parseBudgetTotal(input: string) {
    const trimmed = input.trim();
    const grouped = /^(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})$/;
    const normalized = grouped.test(trimmed) ? trimmed.replace(/,/g, '') : trimmed;
    if (!/^\d+$/.test(normalized)) return null;
    const total = Number(normalized);
    return Number.isSafeInteger(total) && total > 0 && total <= 10 ** 10 ? total : null;
}

export function allocateBudget(total: number, buckets: BudgetBucket[]) {
    if (!buckets.length || !Number.isSafeInteger(total) || total <= 0 || total > 10 ** 10) {
        return null;
    }

    const plannedTotal = buckets.reduce((sum, bucket) => sum + positive(bucket.planned), 0);
    const historyTotal = buckets.reduce((sum, bucket) => sum + positive(bucket.spent), 0);
    const starting = buckets.map(bucket => {
        const label = bucket.label.trim().toLowerCase();
        return Object.prototype.hasOwnProperty.call(starterWeights, label) ? starterWeights[label] : 3;
    });
    const startingTotal = starting.reduce((sum, weight) => sum + weight, 0);
    const basis = historyTotal > 0 ? 'spending' : plannedTotal > 0 ? 'planned' : 'starter';

    const ranked = buckets.map((bucket, index) => {
        const baseline = plannedTotal > 0 ? positive(bucket.planned) / plannedTotal : starting[index] / startingTotal;
        const ratio = historyTotal > 0 ? 0.85 * positive(bucket.spent) / historyTotal + 0.15 * baseline : baseline;
        const exact = total * ratio;
        const amount = Math.floor(exact);
        return { id: bucket.id, amount, remainder: exact - amount, index };
    });
    const leftover = total - ranked.reduce((sum, bucket) => sum + bucket.amount, 0);
    // Assign the remaining whole units to the largest fractional shares so the total is exact.
    ranked.sort((a, b) => b.remainder - a.remainder || a.index - b.index);
    ranked.slice(0, leftover).forEach(bucket => { bucket.amount += 1; });
    return {
        basis,
        amounts: Object.fromEntries(ranked.map(bucket => [bucket.id, bucket.amount])),
    };
}
