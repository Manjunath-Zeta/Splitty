import test from 'node:test';
import assert from 'node:assert/strict';
import { cardTotals, followingRenewal, minorUnits, nextMonthlyDate, validDate, walletLabel } from '../lib/walletMath.ts';

test('wallet keeps purchases separate from payments and refunds and estimates OTB in minor units', () => {
    assert.deepEqual(cardTotals(100000, 20000, [
        { kind: 'purchase', amount: 9500 },
        { kind: 'refund', amount: 1200 },
        { kind: 'payment', amount: 10000 },
    ]), { purchases: 9500, balance: 18300, available: 81700 });
    assert.equal(cardTotals(100, 150, []).available, 0);
    assert.equal(cardTotals(100, 0, [{ kind: 'payment', amount: 20 }]).available, 100);
    assert.equal(minorUnits('1.05'), 105);
    assert.equal(minorUnits('1.005'), null);
    assert.equal(walletLabel('Visa 4111-1111-1111-1111'), false);
});

test('wallet dates validate and clamp short months', () => {
    assert.equal(validDate('2028-02-29'), true);
    assert.equal(validDate('2027-02-29'), false);
    assert.equal(nextMonthlyDate(31, new Date(2027, 1, 15)), '2027-02-28');
    assert.equal(nextMonthlyDate(4, new Date(2027, 1, 15)), '2027-03-04');
    assert.equal(followingRenewal('2027-01-31', 1), '2027-02-28');
});
