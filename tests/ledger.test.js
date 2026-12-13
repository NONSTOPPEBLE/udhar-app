import test from 'node:test';
import assert from 'node:assert/strict';

function calculateItemizedShares(totalAmount, participants) {
  const totalWeight = participants.reduce((sum, p) => sum + (p.multiplier || 1), 0);
  if (totalWeight <= 0) return [];
  return participants.map((p) => ({
    id: p.id,
    share: Number(((totalAmount * (p.multiplier || 1)) / totalWeight).toFixed(2)),
  }));
}

function buildUpiUri({ upiId, name, amount, note }) {
  const params = new URLSearchParams({
    pa: upiId,
    pn: name,
    am: Number(amount).toFixed(2),
    cu: 'INR',
    tn: note || 'Udhar Settlement',
  });
  return `upi://pay?${params.toString()}`;
}

test('splits bill accurately with 1x-5x portion multipliers', () => {
  const shares = calculateItemizedShares(300, [
    { id: 'a', multiplier: 2 },
    { id: 'b', multiplier: 1 },
  ]);
  assert.deepEqual(shares, [
    { id: 'a', share: 200 },
    { id: 'b', share: 100 },
  ]);
});

test('generates valid INR UPI payment URI', () => {
  const uri = buildUpiUri({
    upiId: 'vatsal@upi',
    name: 'Vatsal',
    amount: 150,
    note: 'Dinner split',
  });
  assert.ok(uri.startsWith('upi://pay?'));
  assert.ok(uri.includes('pa=vatsal%40upi'));
  assert.ok(uri.includes('am=150.00'));
  assert.ok(uri.includes('cu=INR'));
});
