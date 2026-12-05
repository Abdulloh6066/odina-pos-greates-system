import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareQarzRepayment, claimQarzBalance, sameQarzPayment, qarzRepaymentShiftIncrement as increment } from '../base44/shared/qarz-repayment.js';

const actor = { id: 'cashier-a', role: 'cashier', shop_id: 'shop-a' };
const shift = { id: 'shift-a', user_id: actor.id, shop_id: actor.shop_id, status: 'open' };
const sale = { id: 'sale-a', customer_id: 'cust-a', shop_id: actor.shop_id, status: 'completed', qarz_balance: 30000, qarz_amount_at_sale: 30000 };
const request = { sale_id: sale.id, shift_id: shift.id, key: 'qarz-2026-request-0001', method: 'cash', amount: 12000 };
const prepare = (patch = {}) => prepareQarzRepayment({ actor, shift, sale, request, postedAt: '2026-12-01T23:00:00Z', ...patch });

test('cash repayment reduces outstanding debt and increases only cash collection, never sale or stock', () => {
  const p = prepare();
  assert.deepEqual(claimQarzBalance(sale, shift, p), { expectedBalance: 30000, remainingBalance: 18000 });
  assert.deepEqual(increment(p), { cash_sales: 12000, expected_cash: 12000, qarz_collected_total: 12000 });
});
test('card and click collections do not increase expected cash', () => {
  for (const [method, field] of [['humo', 'humo_sales'], ['click', 'online_sales']]) {
    assert.deepEqual(increment(prepare({ request: { ...request, method } })), { [field]: 12000, qarz_collected_total: 12000 });
  }
});
test('wrong store, wrong cashier, wrong role and unlinked requests are blocked', () => {
  assert.throws(() => prepare({ actor: { ...actor, shop_id: 'shop-b' } }), { status: 403 });
  assert.throws(() => prepare({ shift: { ...shift, user_id: 'cashier-b' } }), { status: 403 });
  assert.throws(() => prepare({ actor: { ...actor, role: 'production' } }), { status: 403 });
  assert.throws(() => prepare({ sale: { ...sale, customer_id: '' } }), { status: 400 });
});
test('no overpayments, refunded sales, closed shifts or concurrently claimed balances', () => {
  for (const invalidSale of [{ ...sale, qarz_balance: 1000 }, { ...sale, status: 'refunded' },
    { ...sale, qarz_pending_operation: 'prior' }]) assert.throws(() => claimQarzBalance(invalidSale, shift, prepare()), { status: 409 });
  assert.throws(() => claimQarzBalance(sale, { ...shift, status: 'closed' }, prepare()), { status: 409 });
  assert.throws(() => prepare({ request: { ...request, method: 'debt' } }), { status: 400 });
  assert.throws(() => prepare({ request: { ...request, amount: 10.1 } }), { status: 400 });
});
test('retry matches the immutable payment details, not the retry clock', () => {
  const original = prepare();
  assert.equal(sameQarzPayment(original, prepare({ postedAt: '2026-12-02T00:00:00Z' })), true);
  assert.equal(sameQarzPayment(original, { ...original, amount: 1 }), false);
  assert.equal(sameQarzPayment(original, { ...original, sale_id: 'other' }), false);
});
