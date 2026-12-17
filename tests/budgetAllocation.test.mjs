import test from 'node:test';
import assert from 'node:assert/strict';
import { groupBudgetCategories, resolveBudgetAmounts, budgetChartUsage } from '../lib/budgetAmounts.ts';
import { allocateBudget, parseBudgetTotal } from '../lib/allocateBudget.ts';

const bucket = (id, label, spent = 0, planned = 0) => ({ id, label, spent, planned });
const sum = amounts => Object.values(amounts).reduce((total, amount) => total + amount, 0);

test('budget total accepts whole numbers with or without grouping', () => {
    assert.equal(parseBudgetTotal('20000'), 20_000);
    assert.equal(parseBudgetTotal('20,000'), 20_000);
    assert.equal(parseBudgetTotal('1,20,000'), 120_000);
    for (const input of ['', '0', '-3', '20abc', '4.001', '1,2,3', 'Infinity', '20,000.75', '120,50']) {
        assert.equal(parseBudgetTotal(input), null);
    }
});

test('history weights visible categories and preserves the exact total', () => {
    const suggestion = allocateBudget(20_001, [
        bucket('rent', 'Housing', 1200),
        bucket('food', 'Food & Drink', 400),
        bucket('transport', 'Transport', 0),
    ]);
    assert.equal(suggestion.basis, 'spending');
    assert.ok(suggestion.amounts.rent > suggestion.amounts.food);
    assert.ok(suggestion.amounts.food > suggestion.amounts.transport);
    assert.ok(suggestion.amounts.transport > 0);
    assert.equal(sum(suggestion.amounts), 20_001);
    assert.ok(Object.values(suggestion.amounts).every(Number.isInteger));
    assert.equal(allocateBudget(20.01, [bucket('rent', 'Housing')]), null);
});

test('allocation reuses planned proportions and otherwise favors core categories', () => {
    const existing = allocateBudget(101, [bucket('food', 'Food & Drink', 0, 75), bucket('gift', 'Gifts', 0, 25)]);
    assert.deepEqual(existing, { basis: 'planned', amounts: { food: 76, gift: 25 } });
    const starter = allocateBudget(20_000, [bucket('housing', 'Housing'), bucket('other', 'constructor')]);
    assert.equal(starter.basis, 'starter');
    assert.ok(starter.amounts.housing > starter.amounts.other);
    assert.equal(sum(starter.amounts), 20_000);
    assert.equal(allocateBudget(100, []), null);
});


test('same-name categories are grouped before allocating and old category IDs still resolve', () => {
    const duplicates = [
        { id: 'first-food', label: 'Food & Drink' },
        { id: 'copied-food', label: ' food  & drink ', defaultBudget: 50 },
        { id: 'housing', label: 'Housing' },
    ];
    const { categories, resolve } = groupBudgetCategories(duplicates, id => id === 'food' ? duplicates[1] : undefined);
    assert.deepEqual(categories.map(category => category.id), ['first-food', 'housing']);
    assert.equal(categories[0].defaultBudget, 50);
    assert.equal(resolve('copied-food').id, 'first-food');
    assert.equal(resolve('food').id, 'first-food');
    assert.deepEqual(resolveBudgetAmounts({ 'copied-food': 75, 'first-food': 0 }, resolve), { 'first-food': 0 });
    const result = allocateBudget(20_000, categories.map(category => ({ ...category, planned: 0, spent: 0 })));
    assert.equal(sum(result.amounts), 20_000);
    assert.deepEqual(Object.keys(result.amounts).sort(), ['first-food', 'housing']);
});


test('budget usage compares spending to limits, including categories without a plan', () => {
    const categories = [
        { id: 'food', planned: 200, spent: 300 },
        { id: 'rent', planned: 500, spent: 400 },
        { id: 'travel', planned: 0, spent: 100 },
        { id: 'zero', planned: 0, spent: 0 },
    ];
    const chart = budgetChartUsage(categories);
    assert.deepEqual(chart.bars.map(bar => bar.id), ['rent', 'food', 'travel']);
    assert.equal(chart.planned, 700);
    assert.equal(chart.spent, 800);
    assert.equal(chart.scale, 500);
    assert.deepEqual(budgetChartUsage([]), { bars: [], planned: 0, spent: 0, scale: 1 });
    assert.equal(categories[0].id, 'food');
});
