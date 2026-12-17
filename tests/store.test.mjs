import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import ts from 'typescript';
import { create } from 'zustand';
import * as palettes from '../constants/Colors.ts';
import * as budgetAmounts from '../lib/budgetAmounts.ts';
const { resolveBudgetAmounts } = budgetAmounts;
import * as math from '../lib/expenseMath.ts';

// Run the real Zustand actions without loading native storage or a live Supabase client.
function loadStore(rpc, from) {
    const dependencies = {
        zustand: { create },
        'zustand/middleware': { persist: init => init, createJSONStorage: () => null },
        '../lib/expenseMath': math,
        '../lib/budgetAmounts': budgetAmounts,
        '../lib/supabase': { supabase: { rpc, from } },
        '../constants/Colors': palettes,
        'react-native': { Appearance: { getColorScheme: () => 'light' } },
        '../constants/Categories': { CATEGORIES: [] },
        'expo-crypto': { randomUUID }
    };
    const code = ts.transpile(readFileSync('store/useSplittyStore.ts', 'utf8'),
        { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 });
    const exports = {};
    Function('require', 'exports', code)(name => dependencies[name] ?? {}, exports);
    return exports.useSplittyStore;
}

test('save failure leaves state intact, success maps linked contacts and settles only the selected pair', async () => {
    let fail = true;
    const store = loadStore(async (method, {payload}) => {
        assert.equal(method, 'save_expense');
        if (!payload.is_settlement) assert.deepEqual(payload.split_details, {me:100, profile:100, b:100});
        else assert.deepEqual(payload.split_details, {me:100, profile:0});
        return fail ? {error:{message:'offline'}} : {data:{saved:true}};
    });
    const e = {amount:300, groupId:'g', splitWith:[], payerId:'self'};
    await assert.rejects(store.getState().addExpense(e), /Sign in/);
    store.setState({session:{user:{id:'me'}}, friends:[{id:'a',linkedUserId:'profile'},{id:'b'}],
        groups:[{id:'g',members:['self','a','b']}]});
    await assert.rejects(store.getState().addExpense(e,{frequency:'weekly'}), /offline/);
    assert.equal(store.getState().expenses.length,0);
    assert.equal(store.getState().recurringExpenses.length,0);
    fail = false;
    await store.getState().addExpense(e);
    assert.equal(store.getState().groups[0].balance,200);
    await store.getState().settleUp('a','self',100,'g');
    assert.equal(store.getState().groups[0].balance,100);
    assert.deepEqual(store.getState().friends.map(f=>f.balance),[0,100]);
});

test('catch-up posts each due date after login and stops at the next future date', async () => {
    const dates = ['2023-01-01','2023-01-02','2099-01-01'];
    const posted = [];
    const store = loadStore(async (_, args) => {
        assert.equal(args.expected_due,args.payload.date);
        posted.push(args.expected_due);
        return { data:{saved:true,scheduleId:'r',nextDueDate:dates[posted.length]} };
    });
    store.setState({recurringExpenses:[{id:'r',frequency:'daily',active:true,nextDueDate:dates[0],
        amount:5,payerId:'self',splitWith:[]}]});
    assert.equal(await store.getState().checkRecurringExpenses(),0);
    store.setState({session:{user:{id:'me'}}});
    assert.equal(await store.getState().checkRecurringExpenses(),2);
    assert.deepEqual(posted,dates.slice(0,2));
    assert.equal(await store.getState().checkRecurringExpenses(),0);
    assert.equal(store.getState().expenses.length,2);
});

test('appearance follows iOS, respects overrides and keeps custom accents', () => {
    const store = loadStore();
    const state = store.getState;
    assert.equal(state().displayMode, 'system');
    assert.equal(state().designPreference, 'skeuomorphic');
    state().syncSystem('dark');
    assert.equal(state().colors.background, palettes.Skeuomorphic.dark.background);
    state().setDesignPreference('existing');
    assert.equal(state().colors.primary, '#A29AFF');
    state().setAppearance('light');
    state().syncSystem('dark');
    assert.equal(state().colors.background, '#FFFFFF');
    state().setAccent('rose');
    state().setDesignPreference('skeuomorphic');
    assert.equal(state().colors.background, palettes.Skeuomorphic.light.background);
    assert.equal(state().accent, 'rose');
    state().setAppearance('dark');
    assert.equal(state().colors.primary, '#FF82A5');
    state().setAppearance('system');
    assert.equal(state().appearance, 'light');
});


test('budget visibility leaves amounts intact and removing a limit overrides a legacy amount', async () => {
    const store = loadStore();
    const month = '2026-12';
    const original = [{ month, categories: { food: 80, transport: 40 } }];
    store.setState({ budgets: original });
    store.getState().toggleCategoryBudgetVisibility('food');
    assert.deepEqual(store.getState().hiddenBudgetCategories, ['food']);
    assert.strictEqual(store.getState().budgets, original);
    store.getState().toggleCategoryBudgetVisibility('food');

    await store.getState().saveMonthBudget(month, { 'food-current': 0 });
    const resolve = id => ({ id: id === 'food' ? 'food-current' : id });
    const amounts = store.getState().budgets[0].categories;
    assert.deepEqual(resolveBudgetAmounts(amounts, resolve), { 'food-current': 0, transport: 40 });
    assert.deepEqual(resolveBudgetAmounts({ 'food-current': 0, food: 80 }, resolve), { 'food-current': 0 });
});

test('saving budget changes waits for a single upsert and preserves other amounts on failure', async () => {
    let fail = true;
    const rows = [];
    const store = loadStore(undefined, table => ({
        upsert: async batch => {
            assert.equal(table, 'monthly_budgets');
            rows.push(batch);
            return { error: fail ? { message: 'offline' } : null };
        },
    }));
    const month = '2026-12';
    const original = [{ month, categories: { food: 80, transport: 40 } }];
    store.setState({ budgets: original, session: { user: { id: 'me' } } });
    await assert.rejects(store.getState().saveMonthBudget(month, { food: 0, housing: 60 }), /offline/);
    assert.strictEqual(store.getState().budgets, original);
    fail = false;
    await store.getState().saveMonthBudget(month, { food: 0, housing: 60 });
    assert.equal(rows.length, 2);
    assert.deepEqual(rows[1], [
        { user_id: 'me', month, category_id: 'food', amount: 0 },
        { user_id: 'me', month, category_id: 'housing', amount: 60 },
    ]);
    assert.deepEqual(store.getState().budgets[0].categories, { food: 0, transport: 40, housing: 60 });
});


test('budget visibility toggles both copies of a category as one bucket', () => {
    const store = loadStore();
    store.setState({
        categories: [{ id: 'first', label: 'Food & Drink' }, { id: 'duplicate', label: ' food  &  drink ' }],
        hiddenBudgetCategories: ['duplicate'],
    });
    store.getState().toggleCategoryBudgetVisibility('first');
    assert.deepEqual(store.getState().hiddenBudgetCategories, []);
    store.getState().toggleCategoryBudgetVisibility('duplicate');
    assert.deepEqual(store.getState().hiddenBudgetCategories, ['first']);
});

test('changing accounts clears cached contacts and keeps them across same-account token refreshes', () => {
    const store = loadStore();
    store.getState().setSession({ user: { id: 'original' } });
    store.setState({ friends: [{ id: 'old-friend', linkedUserId: 'deleted-profile' }] });
    store.getState().setSession({ user: { id: 'original' }, access_token: 'refreshed' });
    assert.equal(store.getState().friends.length, 1);
    store.getState().setSession({ user: { id: 'new-account' } });
    assert.deepEqual(store.getState().friends, []);
    assert.equal(store.getState().cachedAccountId, 'new-account');
});

test('a friend that failed to save cannot be selected for a split', async () => {
    let offline = true;
    const store = loadStore(undefined, table => ({
        insert: async row => {
            assert.equal(table, 'friends');
            assert.equal(row.user_id, 'me');
            return { error: offline ? { message: 'offline' } : null };
        },
    }));
    store.getState().setSession({ user: { id: 'me' } });
    await assert.rejects(store.getState().addFriend('Friend', undefined, '5551234567'), /Could not save/);
    assert.deepEqual(store.getState().friends, []);
    offline = false;
    const id = await store.getState().addFriend('Friend', undefined, '5551234567');
    assert.equal(store.getState().friends[0].id, id);
});
