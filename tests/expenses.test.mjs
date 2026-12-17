import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareSplit, restoreSplit, calculateBalances, memberBalances, personalExpenseShare } from '../lib/expenseMath.ts';

const group = { id: 'g', members: ['self', 'a', 'b'] };
const base = { amount: 300, groupId: 'g', payerId: 'self', splitWith: [], splitType: 'equal' };
test('group splits survive reload, member changes and a legacy payer-only row', () => {
    const saved = { ...base, ...prepareSplit(base, group.members) };
    assert.deepEqual(saved.splitDetails, { self: 100, a: 100, b: 100 });
    for (const e of [saved, restoreSplit(saved, ['a','c']), restoreSplit({...base, splitDetails:{self:300}}, group.members)]) {
        const result = calculateBalances([e], [{id:'a'}, {id:'b'}], [group]);
        assert.deepEqual(result.friends.map(f => f.balance), [100,100]);
        assert.equal(result.groups[0].balance, 200);
    }
});
test('allocate cents once and preserve unequal shares and settlement direction', () => {
    const split = prepareSplit({...base, amount: 10}, group.members);
    assert.deepEqual(split.splitDetails, {self:3.34, a:3.33, b:3.33});
    const expense = {...base, payerId:'a', splitType:'unequal', splitDetails:{self:25,a:200,b:75}};
    const payment = {...base, isSettlement:true, amount:25, splitWith:['a'], splitDetails:{self:0,a:25}};
    assert.equal(memberBalances([expense]).a, -25);
    assert.equal(memberBalances([expense,payment]).a, 0);
    assert.throws(() => prepareSplit({...expense, amount:299.99}, group.members));
    assert.throws(() => prepareSplit({...expense, splitDetails:{self:-1,a:301}}, group.members));
    assert.throws(() => prepareSplit(base, ['self']));
});


test('personal spending uses the recorded share and excludes settlements and nonparticipants', () => {
    assert.equal(personalExpenseShare({ amount: 10, splitWith: ['a', 'b'], splitDetails: { self: 3.34, a: 3.33, b: 3.33 } }), 3.34);
    assert.equal(personalExpenseShare({ amount: 10, splitWith: ['a', 'b'], splitDetails: { a: 5, b: 5 } }), 0);
    assert.equal(personalExpenseShare({ amount: 10, splitWith: ['a'], splitDetails: { self: 10, a: 0 }, isSettlement: true }), 0);
    assert.equal(personalExpenseShare({ amount: 10, splitWith: ['a'] }), 5);
});
