import test from 'node:test';
import assert from 'node:assert/strict';
import { splitQarzCheckout } from '../base44/shared/qarz-checkout.js';
const valid = new Set(['cash', 'uzcard', 'online']);
const split = (rows, id = 'customer-1') => splitQarzCheckout(30000, rows, id, valid);

test('full credit is not money received', () => {
  assert.deepEqual(split([{ method: 'debt', amount: 30000 }]), { tenders: [], debt: 30000, received: 0 });
});
test('only the actual tender goes to cash/online collections', () => {
  const tenders = [{ method: 'cash', amount: 5000 }, { method: 'online', amount: 10000 }];
  assert.deepEqual(split([...tenders, { method: 'debt', amount: 15000 }]), { tenders, debt: 15000, received: 15000 });
});
test('rejects missing customer, duplicate methods, bad sums and non-positive amounts', () => {
  const debt = { method: 'debt', amount: 30000 };
  assert.throws(() => split([debt], ''));
  assert.throws(() => split([debt, debt]));
  assert.throws(() => split([{ ...debt, amount: 29999 }]));
  assert.throws(() => split([debt, { method: 'cash', amount: -1 }]));
  assert.throws(() => split([debt, { method: 'unknown', amount: 1 }]));
});
