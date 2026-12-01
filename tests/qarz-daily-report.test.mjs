import test from 'node:test';
import assert from 'node:assert/strict';
import { computeShopReport } from '../base44/shared/daily-report-logic.ts';

const sale = { id: 'sale-1', status: 'completed', total: 30000, qarz_amount_at_sale: 30000, payments: [] };
const items = new Map([[sale.id, [{ total_cost_at_sale: 11000, cost_is_estimate: false }]]]);
const posted = { status: 'completed', payment_method: 'cash', amount: 30000 };

test('Qarz is revenue on sale date and money received only on payment date', () => {
  const first = computeShopReport([sale], items);
  assert.deepEqual([first.revenue, first.collections, first.cash, first.qarzIssued, first.saleCount, first.cost], [30000, 0, 0, 30000, 1, 11000]);
  const second = computeShopReport([], items, { qarzPayments: [posted, { ...posted, status: 'pending' }] });
  assert.deepEqual([second.revenue, second.collections, second.cash, second.qarzCollected, second.saleCount, second.cost], [0, 30000, 30000, 30000, 0, 0]);
});

test('mixed tenders only count money actually received', () => {
  const first = computeShopReport([{ ...sale, payments: [{ method: 'bank_card', amount: 10000 }], qarz_amount_at_sale: 20000 }], items);
  assert.deepEqual([first.revenue, first.collections, first.uzcard, first.qarzIssued], [30000, 10000, 10000, 20000]);
});

test('a Qarz return reverses sales on return date but only refunds money already collected', () => {
  for (const payments of [[], [{ method: 'cash', amount: 30000 }]]) {
    const out = computeShopReport([], items, { allSales: [sale], refunds: [{ sale_id: sale.id, amount: 30000, payments }] });
    const returnedCash = payments.length ? -30000 : 0;
    assert.deepEqual([out.revenue, out.collections, out.cash, out.saleCount, out.refundCount, out.cost], [-30000, returnedCash, returnedCash, 0, 1, -11000]);
  }
});

test('legacy complimentary and paid sales are unchanged', () => {
  const out = computeShopReport([
    { id: 'gift', status: 'completed', total: 0, discount: 30000, payments: [] },
    { id: 'paid', status: 'completed', total: 30000, payments: [{ method: 'cash', amount: 30000 }] },
  ], items);
  assert.deepEqual([out.revenue, out.collections, out.cash, out.qarzIssued, out.saleCount], [30000, 30000, 30000, 0, 2]);
});
