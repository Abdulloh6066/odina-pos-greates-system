// Offline regression tests for the dedicated shift-close-v2 backend.
// Proves a zero-sale shift with one tracked ProductStock (qty 6) saves exactly
// one immutable ShiftProductSnapshot with closing quantity 6. No live records used.
import assert from 'node:assert/strict';
import test from 'node:test';
import { memoryBackend } from './helpers/memory-backend.mjs';

function zeroSaleFixture() {
  const db = {
    User: [{
      id: 'cashier',
      email: 'cashier@example.test',
      full_name: 'Test cashier',
      role: 'cashier',
      shop_id: 'shop',
      active: true,
    }],
    Settings: [{ id: 'settings' }],
    Shift: [{
      id: 'shift',
      user_id: 'cashier',
      user_name: 'Test cashier',
      shop_id: 'shop',
      shop_name: 'Odina Branch',
      status: 'open',
      opened_at: '2026-09-08T19:00:00.000Z',
      starting_cash: 0,
      expected_cash: 0,
      cash_sales: 0,
      uzcard_sales: 0,
      humo_sales: 0,
      online_sales: 0,
      bank_transfer_sales: 0,
      total_sales: 0,
      order_count: 0,
      cash_removed: 0,
      refunds_total: 0,
    }],
    Product: [
      { id: 'meselka123', name: 'MESELKA123', image_url: 'meselka.png', active: true, track_stock: true },
    ],
    ProductStock: [
      { id: 'meselka-stock', location_id: 'shop', product_id: 'meselka123', product_name: 'MESELKA123', unit: 'piece', quantity: 6 },
    ],
    StockMovement: [],
    ShiftProductSnapshot: [],
    BudgetBalance: [],
    BudgetTransaction: [],
    ActionHistory: [],
  };
  return { db };
}

function sharedDbHarness(db) {
  return memoryBackend(db, { now: '2026-09-11T08:00:00.000Z', copySeed: false }).client;
}

function loadHandler(client, options = {}) {
  const runtime = memoryBackend({}, { now: options.now || '2026-09-11T08:00:00.000Z' });
  runtime.client.auth = client.auth;
  runtime.client.asServiceRole = client.asServiceRole;
  const extra = {
    Deno: { env: { get: (key) => key === 'TELEGRAM_BOT_TOKEN' ? (options.telegramToken || '') : '' } },
    fetch: options.fetchImpl || (async () => new Response(JSON.stringify({ ok: true, result: { message_id: 1 } }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    })),
  };
  return (body) => runtime.invoke('base44/functions/shift-close-v2/entry.ts', body, extra);
}
const closeBody = () => ({
  action: 'close_shift',
  shift_id: 'shift',
  actual_cash: 0,
  budget_cash_submitted: 0,
  cash_left_for_next_shift: 0,
});

test('zero-sale shift saves exactly one snapshot with closing quantity 6', async () => {
  const f = zeroSaleFixture();
  const client = sharedDbHarness(f.db);
  const call = loadHandler(client);
  const response = await call(closeBody());

  assert.equal(response.status, 200, JSON.stringify(response));
  assert.equal(response.data.runtime_version, 'shift-close-v2-2026-09-15-telegram');
  assert.equal(f.db.Shift[0].status, 'closed');
  assert.equal(f.db.Shift[0].stock_count_completed, true);
  assert.equal(f.db.Shift[0].stock_snapshot_count, 1);
  assert.equal(f.db.ShiftProductSnapshot.length, 1);

  const snapshot = f.db.ShiftProductSnapshot[0];
  assert.equal(snapshot.product_id, 'meselka123');
  assert.equal(snapshot.product_name_snapshot, 'MESELKA123');
  assert.equal(snapshot.unit, 'piece');
  assert.equal(snapshot.expected_quantity, 6);
  assert.equal(snapshot.counted_quantity, 6);
  assert.equal(snapshot.opening_quantity, 6);
  assert.equal(snapshot.received_quantity, 0);
  assert.equal(snapshot.sold_quantity, 0);
  assert.equal(snapshot.waste_quantity, 0);
  assert.equal(snapshot.returned_quantity, 0);
  assert.equal(snapshot.other_change_quantity, 0);
  assert.equal(snapshot.difference, 0);
  assert.equal(snapshot.counted_by_id, '');
  assert.ok(snapshot.closed_at);
});

test('runtime_status reports the new backend version', async () => {
  const f = zeroSaleFixture();
  const client = sharedDbHarness(f.db);
  const call = loadHandler(client);
  const response = await call({ action: 'runtime_status' });

  assert.equal(response.status, 200, JSON.stringify(response));
  assert.equal(response.data.runtime_version, 'shift-close-v2-2026-09-15-telegram');
});

test('closing stock captures store-specific categories, sheet units and only this store’s balances', async () => {
  const { db } = zeroSaleFixture();
  db.Category = [{ id: 'cakes', name: 'Tortlar' }, { id: 'bakery', name: 'Pishiriqlar' }];
  Object.assign(db.Product[0], { category_id: 'cakes', shop_category_ids: { shop: 'bakery' } });
  db.Product.push({ id: 'sheet', name: 'Korj', category_id: 'cakes', track_stock: true });
  db.ProductStock.push(
    { id: 'sheet-stock', location_id: 'shop', product_id: 'sheet', product_name: 'Korj', unit: 'sheet', quantity: 2.5 },
    { id: 'elsewhere', location_id: 'other', product_id: 'sheet', unit: 'sheet', quantity: 99 },
  );
  const call = loadHandler(sharedDbHarness(db));
  const response = await call(closeBody());
  assert.equal(response.status, 200);
  assert.equal(response.data.shift.stock_count_completed, true);
  assert.equal(db.ShiftProductSnapshot.length, 2);
  const cake = db.ShiftProductSnapshot.find(row => row.product_id === 'meselka123');
  assert.deepEqual([cake.category_id_snapshot, cake.category_name_snapshot], ['bakery', 'Pishiriqlar']);
  const sheet = db.ShiftProductSnapshot.find(row => row.product_id === 'sheet');
  assert.deepEqual([sheet.category_name_snapshot, sheet.expected_quantity, sheet.unit], ['Tortlar', 2.5, 'sheet']);
  db.Category[1].name = 'Renamed';
  db.ProductStock[0].quantity = 0;
  const replay = await call(closeBody());
  const saved = replay.data.stock_report.rows.find(row => row.product_id === cake.product_id);
  assert.deepEqual([saved.category_name_snapshot, saved.expected_quantity], ['Pishiriqlar', 6]);
  assert.equal(db.ShiftProductSnapshot.length, 2);
});

test('snapshot is immutable — later stock change does not alter the saved row', async () => {
  const f = zeroSaleFixture();
  const client = sharedDbHarness(f.db);
  const call = loadHandler(client);
  const response = await call(closeBody());

  assert.equal(response.status, 200, JSON.stringify(response));
  f.db.ProductStock[0].quantity = 999;
  assert.equal(f.db.ShiftProductSnapshot[0].expected_quantity, 6);
});

test('shift_closed ActionHistory records the new backend marker', async () => {
  const f = zeroSaleFixture();
  const client = sharedDbHarness(f.db);
  const call = loadHandler(client);
  const response = await call(closeBody());

  assert.equal(response.status, 200, JSON.stringify(response));
  const closed = f.db.ActionHistory.find((row) => row.action === 'shift_closed');
  assert.ok(closed, 'shift_closed audit row was created');
  assert.ok(closed.details.includes('backend shift-close-v2-2026-09-15-telegram'), closed.details);
});

test('successful shift close sends only a TEST-labelled nonfinancial group notice', async () => {
  const f = zeroSaleFixture();
  // Deliberately distinctive values ensure no financial number leaks into the group.
  Object.assign(f.db.Shift[0], { total_sales: 987654321, cash_sales: 12345678,
    uzcard_sales: 23456789, humo_sales: 34567890, online_sales: 45678901,
    bank_transfer_sales: 56789012, refunds_total: 67890123, cash_removed: 78901234,
    expected_cash: 89012345 });
  const client = sharedDbHarness(f.db);
  const sent = [];
  const call = loadHandler(client, {
    telegramToken: 'offline-test-token',
    fetchImpl: async (url, init) => {
      sent.push({ url, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ ok: true, result: { message_id: 777 } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });
  const response = await call({ ...closeBody(), test_mode: true });

  assert.equal(response.status, 200, JSON.stringify(response));
  assert.equal(response.data.telegram_notification.sent, true);
  assert.equal(response.data.telegram_notification.message_id, 777);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.chat_id, '-5570444945');
  assert.match(sent[0].body.text, /🧪 TEST · Smena yopildi/);
  assert.match(sent[0].body.text, /Odina Branch/);
  assert.match(sent[0].body.text, /Test cashier/);
  assert.match(sent[0].body.text, /Batafsil moliyaviy hisobot/);
  for (const forbidden of ['987,654,321','12,345,678','23,456,789','34,567,890',
    '45,678,901','56,789,012','67,890,123','78,901,234','89,012,345',
    'Naqd:', 'Uzcard:', 'Humo:', 'Budgetga topshirildi:', 'Kutilgan naqd:', 'JAMI:']) {
    assert.equal(sent[0].body.text.includes(forbidden), false, 'Group message leaked: '+forbidden);
  }
  assert.ok(f.db.ActionHistory.some((row) => row.action === 'shift_telegram_sent'));
});

test('Telegram failure never rolls back an otherwise successful shift close', async () => {
  const f = zeroSaleFixture();
  const client = sharedDbHarness(f.db);
  const call = loadHandler(client, {
    telegramToken: 'offline-test-token',
    fetchImpl: async () => { throw new Error('offline network failure'); },
  });
  const response = await call({ ...closeBody(), test_mode: true });

  assert.equal(response.status, 200, JSON.stringify(response));
  assert.equal(f.db.Shift[0].status, 'closed');
  assert.equal(response.data.telegram_notification.sent, false);
  assert.equal(response.data.telegram_notification.reason, 'network_error');
  assert.ok(f.db.ActionHistory.some((row) => row.action === 'shift_telegram_failed'));
});

console.log('6 shift-close-v2 regression tests passed. No live data was used.');
