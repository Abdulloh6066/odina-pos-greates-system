import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryBackend } from '../../tests/helpers/memory-backend.mjs';
const endpoint = 'base44/functions/wholesaleSales/entry.ts';
const seed = () => ({
  User: [{ id: 'owner', role: 'admin', active: true }],
  Shop: [{ id: '6a999c5afc5d285f47ee50ad', name: 'Factory', location_type: 'production', active: true }, { id: 'branch', name: 'Branch', location_type: 'shop', active: true }],
  Product: [{ id: 'cake', name: 'Cake', source_type: 'central_produced', production_unit: 'sheet', sheet_price: 200000, price: 15000, pieces_per_sheet: 20, active: true }],
  ProductStock: [{ id: 'stock', location_id: '6a999c5afc5d285f47ee50ad', product_id: 'cake', unit: 'sheet', quantity: 10 }],
});
const prepare = async (f, extra = {}) => {
  const response = await f.invoke(endpoint, { action: 'prepare', source_id: '6a999c5afc5d285f47ee50ad', product_id: 'cake', buyer_type: 'event', buyer_name: 'Wedding', quantity: 0.5, payment_method: 'cash', ...extra });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  return response.data.sale;
};
const confirm = (f, sale) => f.invoke(endpoint, { action: 'confirm', sale_id: sale.id });

test('list price, not piece price or caller totals; preparing does not sell', async () => {
  const f = memoryBackend(seed());
  const sale = await prepare(f, { unit_price: 1, total: 1 });
  assert.equal(sale.unit_price, 200000); assert.equal(sale.total, 100000);
  assert.equal(f.db.ProductStock[0].quantity, 10);
  assert.equal(sale.status, 'draft');
});
test('event sale records the event name and deducts half a sheet once without a branch transfer', async () => {
  const f = memoryBackend(seed()), sale = await prepare(f);
  assert.equal(sale.buyer_type, 'event');
  assert.equal(sale.buyer_name, 'Wedding');
  assert.equal((await confirm(f, sale)).status, 200);
  assert.equal((await confirm(f, sale)).status, 200);
  assert.equal(f.db.ProductStock[0].quantity, 9.5);
  assert.equal(f.db.StockMovement.length, 1);
  assert.equal(f.db.StockTransfer?.length || 0, 0);
  assert.equal(f.db.Sale?.length || 0, 0);
  assert.equal(f.db.WholesaleSale[0].status, 'completed');
});
test('external is retired for new sales while existing external drafts can still complete', async () => {
  const f = memoryBackend(seed());
  const common = { action: 'prepare', source_id: '6a999c5afc5d285f47ee50ad', product_id: 'cake', quantity: 1, payment_method: 'cash' };
  assert.equal((await f.invoke(endpoint, { ...common, buyer_type: 'external', buyer_name: 'Old shop' })).status, 400);
  assert.equal((await f.invoke(endpoint, { ...common, buyer_type: 'event', buyer_name: '   ' })).status, 400);
  assert.equal(f.calls.length, 0);
  await prepare(f);
  const legacy = f.db.WholesaleSale[0];
  Object.assign(legacy, { buyer_type: 'external', buyer_name: 'Old shop' });
  assert.equal((await confirm(f, legacy)).status, 200);
  assert.equal(f.db.WholesaleSale[0].buyer_type, 'external');
  assert.equal(f.db.StockTransfer?.length || 0, 0);
});
test('Odina branch sale creates one receivable transfer with frozen conversion', async () => {
  const f = memoryBackend(seed()), sale = await prepare(f, { buyer_type: 'branch', buyer_id: 'branch' });
  assert.equal((await confirm(f, sale)).status, 200);
  await confirm(f, sale);
  assert.equal(f.db.StockTransfer.length, 1);
  assert.equal(f.db.StockTransfer[0].quantity, 0.5);
  assert.equal(f.db.StockTransfer[0].received_quantity, 10);
  assert.equal(f.db.StockTransfer[0].status, 'pending');
  assert.equal(f.db.ProductStock[0].quantity, 9.5);
});
test('branch receives wholesale sheets through existing transfer flow exactly once', async () => {
  const f = memoryBackend(seed()), sale = await prepare(f, { buyer_type: 'branch', buyer_id: 'branch' });
  await confirm(f, sale);
  const result = await f.invoke('base44/functions/stock-transfer/entry.ts', { action: 'receive_transfer_batch', batch_id: `wholesale-${sale.id}` });
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.equal(f.db.ProductStock.find(s => s.location_id === 'branch').quantity, 10);
  assert.equal(f.db.ProductStock.find(s => s.location_id === '6a999c5afc5d285f47ee50ad').quantity, 9.5);
  await f.invoke('base44/functions/stock-transfer/entry.ts', { action: 'receive_transfer_batch', batch_id: `wholesale-${sale.id}` });
  assert.equal(f.db.ProductStock.find(s => s.location_id === 'branch').quantity, 10);
});

test('piece-stock sale freezes piece deduction and receives branch pieces once', async () => {
  const data = seed();
  Object.assign(data.Product[0], { production_unit: 'piece', pieces_per_sheet: 12, sheet_price: 384000 });
  Object.assign(data.ProductStock[0], { unit: 'piece', quantity: 24 });
  const f = memoryBackend(data), sale = await prepare(f, { buyer_type: 'branch', buyer_id: 'branch' });
  assert.equal(sale.total, 192000);
  assert.equal(sale.stock_quantity, 6);
  assert.equal(sale.stock_unit, 'piece');
  f.db.Product[0].pieces_per_sheet = 20;
  assert.equal((await confirm(f, sale)).status, 200);
  assert.equal((await confirm(f, sale)).status, 200);
  assert.equal(f.db.ProductStock[0].quantity, 18);
  assert.equal(f.db.StockMovement[0].unit, 'piece');
  assert.equal(f.db.StockMovement[0].quantity_change, -6);
  const result = await f.invoke('base44/functions/stock-transfer/entry.ts', { action: 'receive_transfer_batch', batch_id: `wholesale-${sale.id}` });
  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.equal(f.db.ProductStock.find(s => s.location_id === 'branch').quantity, 6);
  assert.equal(f.db.ProductStock.find(s => s.location_id === '6a999c5afc5d285f47ee50ad').quantity, 18);
});

test('whole tort uses dona price, whole quantities, and dona branch receipt', async () => {
  const data = seed();
  Object.assign(data.Product[0], { category_name: 'Tortlar', name: 'Bento', price: 80000, sheet_price: 999000, production_unit: 'piece', pieces_per_sheet: 20 });
  Object.assign(data.ProductStock[0], { unit: 'piece', quantity: 10 });
  const f = memoryBackend(data), sale = await prepare(f, { quantity: 2, buyer_type: 'branch', buyer_id: 'branch' });
  assert.equal(sale.unit, 'piece'); assert.equal(sale.unit_price, 80000); assert.equal(sale.total, 160000);
  assert.equal(sale.stock_quantity, 2);
  assert.equal((await confirm(f, sale)).status, 200);
  assert.equal(f.db.ProductStock[0].quantity, 8);
  assert.equal(f.db.StockTransfer[0].unit, 'piece');
  assert.equal(f.db.StockTransfer[0].received_quantity, 2);
  const r = await f.invoke('base44/functions/stock-transfer/entry.ts', { action: 'receive_transfer_batch', batch_id: `wholesale-${sale.id}` });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(f.db.ProductStock.find(s => s.location_id === 'branch').quantity, 2);
  const half = await f.invoke(endpoint, { action: 'prepare', source_id: '6a999c5afc5d285f47ee50ad', product_id: 'cake', quantity: 0.5, buyer_type: 'event', buyer_name: 'Wedding', payment_method: 'cash' });
  assert.equal(half.status, 400);
  assert.equal(f.db.WholesaleSale.length, 1);
});

test('concurrent confirmations cannot double-sell', async () => {
  const f = memoryBackend(seed()), sale = await prepare(f);
  const results = await Promise.all([confirm(f, sale), confirm(f, sale)]);
  assert.ok(results.some(r => r.status === 200));
  assert.equal(f.db.ProductStock[0].quantity, 9.5);
  assert.equal(f.db.StockMovement.length, 1);
});
test('lost stock-write response resumes with same stock marker', async () => {
  const f = memoryBackend(seed()), sale = await prepare(f);
  const update = f.entities.ProductStock.updateMany;
  f.entities.ProductStock.updateMany = async (...args) => { await update(...args); throw Error('Lost reply'); };
  assert.equal((await confirm(f, sale)).status, 500);
  assert.equal(f.db.ProductStock[0].quantity, 9.5);
  assert.equal((await confirm(f, sale)).status, 409);
  f.entities.ProductStock.updateMany = update;
  f.db.WholesaleSale[0].lock_until = '2000-01-01T00:00:00Z';
  assert.equal((await confirm(f, sale)).status, 200);
  assert.equal(f.db.ProductStock[0].quantity, 9.5);
});
test('lost transfer response resumes without a duplicate or another deduction', async () => {
  const f = memoryBackend(seed()), sale = await prepare(f, { buyer_type: 'branch', buyer_id: 'branch' });
  const create = f.entities.StockTransfer.create;
  f.entities.StockTransfer.create = async data => { await create(data); throw Error('Lost reply'); };
  assert.equal((await confirm(f, sale)).status, 500);
  f.entities.StockTransfer.create = create;
  f.db.WholesaleSale[0].lock_until = '2000-01-01T00:00:00Z';
  assert.equal((await confirm(f, sale)).status, 200);
  assert.equal(f.db.StockTransfer.length, 1); assert.equal(f.db.StockMovement.length, 1);
  assert.equal(f.db.ProductStock[0].quantity, 9.5);
});
test('draft cancellation never changes inventory', async () => {
  const f = memoryBackend(seed()), sale = await prepare(f);
  assert.equal((await f.invoke(endpoint, { action: 'cancel', sale_id: sale.id })).status, 200);
  assert.equal((await confirm(f, sale)).status, 409);
  assert.equal(f.db.ProductStock[0].quantity, 10);
});
test('price and quantity validation fails before any write', async () => {
  for (const changes of [{ quantity: 0.25 }, { quantity: -1 }, { quantity: 10001 }]) {
    const f = memoryBackend(seed());
    const r = await f.invoke(endpoint, { action: 'prepare', source_id: '6a999c5afc5d285f47ee50ad', product_id: 'cake', buyer_type: 'event', buyer_name: 'Wedding', payment_method: 'cash', ...changes });
    assert.equal(r.status, 400); assert.equal(f.calls.length, 0);
  }
  const data = seed(); delete data.Product[0].sheet_price;
  const f = memoryBackend(data);
  const r = await f.invoke(endpoint, { action: 'prepare', source_id: '6a999c5afc5d285f47ee50ad', product_id: 'cake', quantity: 1, buyer_type: 'event', buyer_name: 'Wedding', payment_method: 'cash' });
  assert.equal(r.status, 400); assert.equal(f.calls.length, 0);
});
test('cashier cannot sell and production staff cannot choose another source', async () => {
  for (const actor of [{ role: 'cashier', shop_id: '6a999c5afc5d285f47ee50ad' }, { role: 'production', shop_id: 'other' }]) {
    const data = seed(); Object.assign(data.User[0], actor);
    const f = memoryBackend(data);
    const r = await f.invoke(endpoint, { action: 'prepare', source_id: '6a999c5afc5d285f47ee50ad' });
    assert.equal(r.status, 403); assert.equal(f.calls.length, 0);
  }
});
test('sales from zero or negative stock deduct once and preserve the signed movement', async () => {
  const f = memoryBackend(seed());
  f.db.ProductStock[0].quantity = 0;
  for (const before of [0, -0.5]) {
    const sale = await prepare(f);
    assert.equal((await confirm(f, sale)).status, 200);
    assert.equal((await confirm(f, sale)).status, 200);
    assert.equal(f.db.ProductStock[0].quantity, before - 0.5);
    assert.equal(f.db.StockMovement.at(-1).balance_before, before);
    assert.equal(f.db.StockMovement.at(-1).balance_after, before - 0.5);
  }
  assert.equal(f.db.StockMovement.length, 2);
});

test('first warehouse sale uses the configured stock unit and leaves drafts stock-neutral', async () => {
  const data = seed();
  data.ProductStock = [];
  data.Product[0].production_unit = 'piece';
  const f = memoryBackend(data);
  const sale = await prepare(f, { buyer_type: 'branch', buyer_id: 'branch' });
  assert.equal(f.db.ProductStock.length, 0);
  assert.equal((await confirm(f, sale)).status, 200);
  assert.equal((await confirm(f, sale)).status, 200);
  assert.equal(f.db.ProductStock.length, 1);
  assert.equal(f.db.ProductStock[0].unit, 'piece');
  assert.equal(f.db.ProductStock[0].quantity, -10);
  assert.equal(f.db.StockTransfer.length, 1);
  assert.equal(f.db.StockTransfer[0].received_quantity, 10);
});

test('two first sales of the same product share one warehouse balance', async () => {
  const data = seed();
  data.ProductStock = [];
  const f = memoryBackend(data);
  const sales = [await prepare(f), await prepare(f)];
  const results = await Promise.all(sales.map(s => confirm(f, s)));
  for (let i = 0; i < sales.length; i++) {
    if (results[i].status !== 200) assert.equal((await confirm(f, sales[i])).status, 200);
  }
  assert.equal(f.db.ProductStock.length, 1);
  assert.equal(f.db.ProductStock[0].quantity, -1);
  assert.equal(f.db.StockMovement.length, 2);
});

test('a partial balance can be oversold and later stock credits offset the deficit', async () => {
  const f = memoryBackend(seed());
  f.db.ProductStock[0].quantity = 0.5;
  const sale = await prepare(f, { quantity: 2 });
  assert.equal((await confirm(f, sale)).status, 200);
  assert.equal(f.db.ProductStock[0].quantity, -1.5);
  const receipt = await f.invoke('base44/functions/warehouse-stock/entry.ts', {
    action: 'adjust_stock', item_kind: 'product', item_id: 'cake',
    location_id: sale.source_id, quantity_change: 1, movement_type: 'adjustment', reason: 'Kirim',
  });
  assert.equal(receipt.status, 200, JSON.stringify(receipt.data));
  assert.equal(f.db.ProductStock[0].quantity, -0.5);
});

const mixedOrder = () => {
  const data = seed();
  data.Product.push(
    { ...data.Product[0], id: 'bento', name: 'Bento', category_name: 'Tortlar', production_unit: 'piece', price: 80000 },
    { ...data.Product[0], id: 'beze', name: 'Beze', production_unit: 'piece', sheet_price: 4000, pieces_per_sheet: 1 },
  );
  const request = { action: 'prepare', source_id: data.Shop[0].id, buyer_type: 'branch', buyer_id: 'branch', payment_method: 'cash',
    items: [{ product_id: 'cake', quantity: 0.5 }, { product_id: 'bento', quantity: 2 }, { product_id: 'beze', quantity: 1 }] };
  return { f: memoryBackend(data), request };
};

test('one mixed branch sale freezes its total and all lines, and the branch receives one complete batch', async () => {
  const { f, request } = mixedOrder();
  const draft = await f.invoke(endpoint, { ...request, total: 1 });
  assert.equal(draft.status, 200, JSON.stringify(draft.data));
  const sale = draft.data.sale;
  assert.equal(f.db.WholesaleSale.length, 1);
  assert.equal(sale.total, 264000);
  assert.equal(sale.items.length, 3);
  assert.equal(f.db.ProductStock.length, 1);
  f.db.Product[1].price = 99999;
  assert.equal((await confirm(f, sale)).data.sale.status, 'processing');
  const receive = () => f.invoke('base44/functions/stock-transfer/entry.ts', { action: 'receive_transfer_batch', batch_id: 'wholesale-' + sale.id });
  assert.equal((await receive()).status, 409);
  const done = await confirm(f, sale);
  assert.equal(done.data.sale.status, 'completed');
  assert.equal(done.data.sale.items[1].unit_price, 80000);
  assert.equal((await confirm(f, sale)).status, 200);
  assert.deepEqual(f.db.StockTransfer.map(line => line.line_number), [1, 2, 3]);
  assert.ok(f.db.StockTransfer.every(line => line.batch_item_count === 3 && line.batch_id === 'wholesale-' + sale.id));
  assert.equal(f.db.StockMovement.length, 3);
  assert.deepEqual(f.db.ProductStock.map(row => row.quantity), [9.5, -2, -1]);
  assert.equal((await receive()).status, 200);
  assert.equal((await receive()).status, 409);
  assert.deepEqual(f.db.ProductStock.filter(s => s.location_id === 'branch').map(s => s.quantity), [10, 2, 1]);
});

test('grouped sale resumes after an uncertain middle-line write without double deduction or transfer', async () => {
  const { f, request } = mixedOrder();
  const { sale } = (await f.invoke(endpoint, request)).data;
  const create = f.entities.StockTransfer.create;
  f.entities.StockTransfer.create = async data => {
    const result = await create(data);
    if (data.line_number === 2) throw Error('Lost reply');
    return result;
  };
  assert.equal((await confirm(f, sale)).status, 500);
  assert.equal((await confirm(f, sale)).status, 409);
  f.db.WholesaleSale[0].lock_until = '2000-01-01T00:00:00Z';
  f.entities.StockTransfer.create = create;
  assert.equal((await confirm(f, sale)).data.sale.status, 'completed');
  assert.equal(f.db.StockMovement.length, 3);
  assert.equal(f.db.StockTransfer.length, 3);
  assert.deepEqual(f.db.StockMovement.map(row => [row.balance_before, row.balance_after]), [[10, 9.5], [0, -2], [0, -1]]);
});

test('invalid and repeated grouped lines fail before a draft is saved; cancellation leaves all stock in place', async () => {
  const { f, request } = mixedOrder();
  for (const items of [[], [...request.items, request.items[0]], [request.items[0], { product_id: 'bento', quantity: 0.5 }],
    [request.items[0], { product_id: 'missing', quantity: 1 }], Array(51).fill(request.items[0])]) {
    assert.equal((await f.invoke(endpoint, { ...request, items })).status, 400);
    assert.equal(f.calls.length, 0);
  }
  const { sale } = (await f.invoke(endpoint, request)).data;
  assert.equal((await f.invoke(endpoint, { action: 'cancel', sale_id: sale.id })).status, 200);
  assert.equal(f.db.ProductStock[0].quantity, 10);
  assert.equal(f.db.StockTransfer?.length || 0, 0);
});
