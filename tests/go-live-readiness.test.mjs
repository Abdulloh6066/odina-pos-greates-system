// Offline-only go-live safeguards: mocked entity reads; never touches production.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { BACKUP_ENTITIES, collectBusinessBackup } from '../src/lib/read-only-backup.js';
import { buildPendingSale } from '../src/lib/offline-sales.js';
import { memoryBackend } from './helpers/memory-backend.mjs';

const read = (path) => readFileSync(path, 'utf8');

function mockArchiveHandlers(overrides = {}) {
  const calls = [];
  const entities = Object.fromEntries(BACKUP_ENTITIES.map((name) => [name, {
    filter: async (query, sort, limit, skip, fields) => {
      calls.push({ name, query, sort, limit, skip, fields });
      assert.equal(sort, 'id');
      assert.equal(skip, 0);
      return (overrides[name] || []).filter((row) => (!query.id || row.id > query.id.$gt)
        && (!row.created_date || row.created_date <= query.created_date.$lte)).slice(0, limit);
    },
  }]));
  return { entities, calls };
}

test('read-only backup includes business and finance ledgers, excludes credentials and secret-bearing entities', () => {
  for (const name of ['Product', 'ProductStock', 'IngredientStock', 'Sale', 'SaleItem', 'Payment', 'OrderPayment', 'Shift', 'StockMovement', 'BudgetTransaction', 'CustomerOrder', 'SupplierReceipt', 'WholesaleSale', 'SupplierOpeningDebt', 'IngredientRequisition', 'BudgetExpenseCategory']) {
    assert.ok(BACKUP_ENTITIES.includes(name), name);
  }
  for (const name of ['SecuritySettings', 'PendingStaffInvite', 'TelegramControl', 'TelegramDelivery', 'TelegramReportAccess', 'TelegramOrderBotState']) {
    assert.ok(!BACKUP_ENTITIES.includes(name), name);
  }
  assert.match(read('src/pages/DailyExport.jsx'), /<BusinessBackupPanel user=\{user\}/);
  const panel = read('src/components/security/BusinessBackupPanel.jsx');
  assert.match(panel, /user\?\.role !== 'admin'/);
  assert.doesNotMatch(panel, /asServiceRole|entities\.\w+\.(create|update|delete)/);
  assert.match(read('src/pages/Security.jsx'), /<BusinessBackupPanel user=\{user\}/);
});

test('download contains large and empty ledgers, projected business fields and only rows created by the start time', async () => {
  const sales = Array.from({ length: 10503 }, (_, i) => ({ id: String(i).padStart(6, '0'), total: 40000 }));
  const generatedAt = '2026-09-18T15:00:00.000Z';
  const { entities, calls } = mockArchiveHandlers({
    Sale: [...sales, { id: 'later', created_date: '2026-09-18T15:00:01.000Z' }],
    User: [{ id: 'u1', shop_id: 's1', password: 'private', email: 'private', data: { secret: 'private' } }],
    DiscountCode: [{ id: 'd1', usage_count: 1, code: 'private' }],
    WholesaleSale: [{ id: 'w1', lock_token: 'private', items: [{ product_id: 'p1' }] }],
  });
  const download = await collectBusinessBackup(entities, { generatedAt });
  const json = await download.blob.text();
  const result = JSON.parse(json);
  assert.deepEqual(result.records.Sale, sales);
  assert.equal(result.counts.Sale, 10503);
  assert.equal(download.total, 10506);
  assert.deepEqual(Object.keys(result.records), [...BACKUP_ENTITIES]);
  assert.deepEqual(result.records.Refund, []);
  assert.deepEqual(result.records.WholesaleSale[0].items, [{ product_id: 'p1' }]);
  assert.equal(result.records.User[0].shop_id, 's1');
  assert.equal(result.records.DiscountCode[0].usage_count, 1);
  assert.ok(!json.includes('private'));
  assert.ok(!calls.find((call) => call.name === 'User').fields.includes('email'));
  assert.equal(result.generated_at, generatedAt);
});

test('backup fails closed when an entity fails or records repeat; no partial file is generated', async () => {
  const { entities } = mockArchiveHandlers();
  entities.Payment.filter = async () => { throw new Error('Read denied'); };
  await assert.rejects(() => collectBusinessBackup(entities), /Read denied/);
  const duplicates = mockArchiveHandlers({ Product: [{ id: 'duplicate' }, { id: 'duplicate' }] });
  await assert.rejects(() => collectBusinessBackup(duplicates.entities), /takrorlandi/);
});

test('front end, offline queue and server all require exact payment totals including 1 UZS difference', () => {
  assert.match(read('src/components/pos/PaymentModal.jsx'), /if \(sum !== total\)/);
  assert.match(read('base44/functions/complete-sale/entry.ts'), /if \(paidTotal !== total\)/);
  assert.match(read('src/lib/offline-sales.js'), /paid !== total/);
  const request = {
    idempotencyKey: 'pos-offline-ready-123456789',
    shift: { id: 'shift-1', shop_id: 'shop-1' },
    user: { id: 'user-1' },
    cart: [{ product_id: 'cake', product_name: 'Cake', price: 10000, quantity: 1 }],
  };
  assert.throws(() => buildPendingSale({ ...request, payments: [{ method: 'cash', amount: 9999 }] }), /To‘lov summasi/);
  assert.throws(() => buildPendingSale({ ...request, payments: [{ method: 'cash', amount: 10001 }] }), /To‘lov summasi/);
  assert.equal(buildPendingSale({ ...request, payments: [{ method: 'cash', amount: 10000 }] }).local_sale.total, 10000);
});

test('stock count approval denies cashiers and managers outside their assigned shop', async () => {
  for (const [role, shopId] of [['cashier', 'shop'], ['manager', 'other-shop']]) {
    const f = memoryBackend({
      User: [{ id: 'staff', role, shop_id: shopId, active: true }],
      Shop: [{ id: 'shop', name: 'Do‘kon', active: true, location_type: 'shop' },
        { id: 'other-shop', name: 'Boshqa do‘kon', active: true, location_type: 'shop' }],
      StockCount: [{ id: 'count', location_id: 'shop', status: 'submitted' }],
      ProductStock: [{ id: 'stock', location_id: 'shop', product_id: 'product', quantity: 10 }],
    });
    const before = structuredClone(f.db.ProductStock);
    const result = await f.invoke('base44/functions/stock-count/entry.ts', { action: 'approve_count', count_id: 'count' });
    assert.equal(result.status, 403, JSON.stringify(result));
    assert.deepEqual(f.db.ProductStock, before);
    assert.ok(!f.calls.some(([, action]) => action === 'update' || action === 'updateMany' || action === 'create'));
  }
  const f = memoryBackend({
    User: [{ id: 'manager', role: 'manager', shop_id: 'shop', active: true }],
    Shop: [{ id: 'shop', name: 'Do‘kon', active: true, location_type: 'shop' }],
    StockCount: [{ id: 'mine', location_id: 'shop', status: 'draft' }, { id: 'other', location_id: 'other-shop', status: 'draft' }],
  });
  const visible = await f.invoke('base44/functions/stock-count/entry.ts', { action: 'list_counts' });
  assert.equal(visible.status, 200);
  assert.deepEqual(visible.data.counts.map(row => row.id), ['mine']);
});

test('receipt remains 80mm and includes wishes and per-shop snapshotted contacts', () => {
  const css = read('src/index.css');
  const receipt = read('src/components/pos/Receipt.jsx');
  assert.match(css, /@page \{ size: 80mm auto; margin: 0; \}/);
  assert.match(receipt, /receiptWishForSale\(sale\)/);
  for (const field of ['receipt_instagram_snapshot', 'receipt_phone_snapshot', 'receipt_address_snapshot']) assert.match(receipt, new RegExp(field));
  assert.match(receipt, /startReceiptPrint\(/);
  assert.match(read('src/lib/receipt-print-lifecycle.js'), /win\.print\(\)/);
});
