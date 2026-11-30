import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { transformSync } from 'esbuild';
import React from 'react';
import { act, create } from 'react-test-renderer';
import { groupClosingStock, stockBalanceLabel } from '../lib/kassa-stock.js';
import { formatUzbekistanDateTime } from '../lib/uzbekistan-time.js';

const shift = { id: 'shift', shop_id: 'a', shop_name: 'Do‘kon A', closed_at: '2026-11-30T18:15:00Z',
  stock_count_completed: true, stock_snapshot_count: 2 };
const rows = [
  { shift_id: 'shift', shop_id: 'a', product_id: 't', product_name_snapshot: 'Tort', category_id_snapshot: 'c',
    category_name_snapshot: 'Tortlar', expected_quantity: 0, unit: 'piece' },
  { shift_id: 'shift', shop_id: 'a', product_id: 'l', product_name_snapshot: 'Korj', category_id_snapshot: 'b',
    category_name_snapshot: 'Pishiriqlar', expected_quantity: 2.5, unit: 'sheet' },
];

function openDialog(options = {}) {
  const jobs = [];
  let dismissals = 0;
  const modules = {
    react: React, 'react-dom': { createPortal: children => children }, 'lucide-react': { Printer: 'svg' },
    '@/lib/kassa-stock': { groupClosingStock, stockBalanceLabel }, '@/lib/uzbekistan-time': { formatUzbekistanDateTime },
    '@/components/ui/button': { Button: 'button' }, '@/components/ui/odina-select': 'select',
    '@/components/ui/dialog': { Dialog: 'section', DialogContent: 'div', DialogDescription: 'p', DialogHeader: 'header',
      DialogTitle: 'h2', DialogFooter: 'footer' },
    '@/lib/receipt-print-lifecycle': { startReceiptPrint: options => { jobs.push(options); } },
  };
  const load = name => {
    const src = readFileSync(new URL('../components/pos/' + name + '.jsx', import.meta.url), 'utf8');
    const { code } = transformSync(src, { loader: 'jsx', format: 'cjs' });
    const module = { exports: {} };
    vm.runInNewContext(code, { module, exports: module.exports, require: id => modules[id], document: { body: {} } });
    return module.exports;
  };
  modules['@/components/pos/KassaStockPrint'] = load('KassaStockPrint');
  const Dialog = load('ShiftStockPrintDialog').default;
  let view;
  act(() => { view = create(React.createElement(Dialog, { shift, rows, onClose: () => { dismissals++; }, ...options })); });
  const click = label => act(() => view.root.findAllByType('button').find(node => node.children.includes(label)).props.onClick());
  return { view, jobs, click, dismissals: () => dismissals, unmount: () => act(() => view.unmount()) };
}

test('the close prompt can be skipped, and printing starts only on an explicit click', () => {
  const f = openDialog();
  try {
    assert.equal(f.jobs.length, 0);
    f.click('Hozir emas');
    assert.equal(f.dismissals(), 1);
    assert.equal(f.jobs.length, 0);
  } finally { f.unmount(); }
});

test('one print job renders a separate labeled sheet for each category, using the closing time and quantities', () => {
  const f = openDialog();
  try {
    f.click('Chop etish');
    assert.equal(f.jobs.length, 1);
    const paper = f.view.root.findByType('article');
    const sheets = paper.findAllByProps({ className: 'closing-category' });
    assert.deepEqual(sheets.map(s => s.findByType('h1').children[0]), ['Pishiriqlar', 'Tortlar']);
    assert.deepEqual(sheets.map(s => s.findAllByType('td')[1].children[0]), ['2.5 list', '0 dona']);
    for (const sheet of sheets) {
      const labels = sheet.findByType('header').findAllByType('p').map(p => p.children.join(''));
      assert.deepEqual(labels, ['Do‘kon A', 'Smena yopilishi · ' + formatUzbekistanDateTime(shift.closed_at)]);
      assert.equal(sheet.findAllByType('td')[2].children.length, 0);
    }
    assert.match(paper.findByType('style').children[0], /\.closing-category \+ \.closing-category\s*\{[^}]*break-before: page/);
    act(() => f.jobs[0].onDone());
    assert.equal(f.dismissals(), 1);
  } finally { f.unmount(); }
});

test('history can reprint only the chosen category and recover from an unavailable printer', () => {
  const f = openDialog({ reprint: true });
  try {
    act(() => f.view.root.findByType('select').props.onChange({ target: { value: 'c' } }));
    f.click('Chop etish');
    assert.deepEqual(f.view.root.findByType('article').findAllByType('h1').map(n => n.children[0]), ['Tortlar']);
    act(() => { f.jobs[0].onWarning('Xato'); f.jobs[0].onDone(); });
    assert.equal(f.dismissals(), 0);
    assert.equal(f.view.root.findByProps({ role: 'alert' }).children[0], 'Xato');
    f.click('Chop etish');
    assert.equal(f.jobs.length, 2);
  } finally { f.unmount(); }
});

test('missing, partial, mixed-store and empty snapshots never produce paper', () => {
  for (const entry of [null, rows.slice(0, 1), [rows[0], null], [rows[0], { ...rows[1], shop_id: 'other' }], []]) {
    const f = openDialog({ rows: entry, shift: entry?.length === 0 ? { ...shift, stock_snapshot_count: 0 } : shift });
    try {
      assert.equal(f.view.root.findAllByType('button').length, 1);
      f.click('Yopish');
      assert.equal(f.jobs.length, 0);
    } finally { f.unmount(); }
  }
});
