import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import { act, create } from 'react-test-renderer';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import * as shelf from '../lib/cake-stock-shelf.js';
import { groupShopStock, stockBalanceLabel } from '../lib/kassa-stock.js';
import { formatUzbekistanDateTime } from '../lib/uzbekistan-time.js';

const products = [
  { id: 'cake', name: 'Tort', category_id: 'food', shop_category_ids: { a: 'sweets' } },
  { id: 'bread', name: 'Non', category_id: 'food' },
  { id: 'new', name: 'Yangi', category_id: 'food' },
  { id: 'other', name: 'Boshqa', available_shop_ids: ['b'] },
];
const categories = [{ id: 'food', name: 'Taom' }, { id: 'sweets', name: 'Shirinlik' }, { id: 'empty', name: 'Ichimlik' }];
const stock = [
  { location_id: 'a', product_id: 'cake', quantity: -2.5, unit: 'piece' },
  { location_id: 'a', product_id: 'bread', quantity: 0, unit: 'piece' },
  { location_id: 'a', product_id: 'old', product_name: 'List', quantity: 4, unit: 'sheet' },
  { location_id: 'b', product_id: 'cake', quantity: 80, unit: 'piece' },
];

test('keeps store balances, signed quantities, empty categories and products without a count', () => {
  const groups = groupShopStock(products, categories, stock, 'a');
  const items = groups.flatMap(group => group.items);
  assert.equal(groups.find(group => group.id === 'sweets').items[0].quantity, -2.5);
  assert.equal(groups.find(group => group.id === 'empty').items.length, 0);
  assert.equal(items.find(row => row.id === 'bread').quantity, 0);
  assert.equal(items.find(row => row.id === 'new').quantity, null);
  assert.equal(items.find(row => row.id === 'old').unit, 'sheet');
  assert.equal(items.some(row => row.id === 'other' || row.quantity === 80), false);
  const duplicate = groupShopStock(products, categories, [...stock, stock[0]], 'a');
  assert.equal(duplicate.find(group => group.id === 'sweets').items[0].invalid, true);
});

test('Kassa opens on All, filters by category and clears the old store when the shop changes', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  let context = { user: { id: 'cashier', role: 'cashier', shop_id: 'a', shop_name: 'Do‘kon A' } };
  const requested = [];
  const base44 = { entities: {
    Product: { list: async () => products }, Category: { list: async () => categories },
    ProductStock: {
      filter: async ({ location_id }) => { requested.push(location_id); return stock.filter(row => row.location_id === location_id); },
      subscribe: () => () => {},
    },
  } };
  const tag = name => ({ children, ...props }) => React.createElement(name, props, children);
  let printJob;
  const modules = {
    react: { ...React, default: React }, 'react-router-dom': { useOutletContext: () => context },
    'react-dom': { createPortal: children => children },
    '@tanstack/react-query': { useQuery }, 'lucide-react': { RefreshCw: tag('svg'), Printer: tag('svg') },
    '@/api/base44Client': { base44 }, '@/components/ui/button': { Button: tag('button') },
    '@/components/ui/odina-select': { default: tag('select') }, '@/lib/cake-stock-shelf': shelf,
    '@/lib/kassa-stock': { groupShopStock, stockBalanceLabel }, '@/lib/uzbekistan-time': { formatUzbekistanDateTime },
    '@/lib/receipt-print-lifecycle': { startReceiptPrint: options => { printJob = options; } },
  };
  function loadComponent(path) {
    const jsx = readFileSync(new URL(path, import.meta.url), 'utf8');
    const { outputText } = ts.transpileModule(jsx, { compilerOptions: {
      jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    } });
    const exports = {};
    vm.runInNewContext(outputText, { exports, require: name => modules[name], document: { body: {} }, setTimeout, clearTimeout });
    return exports;
  }
  modules['@/components/pos/KassaStockPrint'] = loadComponent('../components/pos/KassaStockPrint.jsx');
  modules['@/hooks/useShopProductBalances'] = loadComponent('../hooks/useShopProductBalances.js');
  const Page = loadComponent('../pages/KassaStock.jsx').default;
  const render = () => React.createElement(QueryClientProvider, { client }, React.createElement(Page));
  let view;
  const rows = () => view.root.findAllByType('li').map(li => li.findAllByType('span').map(span => span.children.join('')).join(' '));
  const choose = id => act(() => view.root.findByType('select').props.onChange({ target: { value: id } }));
  const printButton = () => view.root.findAllByType('button').find(button => button.children.includes('Chop etish'));
  const print = () => act(() => printButton().props.onClick());
  const paper = () => view.root.findByType('article');
  const printedRows = () => paper().findAllByType('tr').map(row => row.findAllByType('td').map(cell => cell.children.join('')).join(' '));
  try {
    await act(async () => { view = create(render()); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
    assert.deepEqual(requested, ['a']);
    assert.equal(view.root.findByType('select').props.value, 'all');
    assert.deepEqual(rows(), ['Non 0 dona', 'Yangi Sanoq kiritilmagan', 'Tort -2.5 dona', 'List 4 list']);
    print();
    assert.equal(printJob.printClass, 'odina-stock-printing');
    assert.equal(printButton().props.disabled, true);
    assert.deepEqual(printedRows(), rows());
    assert.ok(paper().findAllByType('p').some(p => p.children.includes('Do‘kon A')));
    assert.ok(paper().findAllByType('p').some(p => p.children.includes('Barchasi')));
    act(() => printJob.onDone());
    choose('sweets');
    assert.deepEqual(rows(), ['Tort -2.5 dona']);
    print();
    assert.deepEqual(printedRows(), ['Tort -2.5 dona']);
    assert.ok(paper().findAllByType('p').some(p => p.children.includes('Shirinlik')));
    act(() => printJob.onDone());
    assert.equal(view.root.findAllByType('article').length, 0);
    choose('empty');
    assert.equal(rows().length, 0);
    assert.equal(printButton().props.disabled, true);
    choose('all');
    assert.equal(rows().length, 4);
    context = { user: { id: 'admin', role: 'admin' }, adminShopScope: { ready: true, specificShopId: '', shops: [] } };
    act(() => view.update(render()));
    assert.equal(rows().length, 0);
    assert.equal(requested.length, 1);
    context.adminShopScope.specificShopId = 'b';
    await act(async () => { view.update(render()); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
    assert.deepEqual(requested, ['a', 'b']);
    assert.ok(rows().includes('Tort 80 dona'));
    assert.ok(!rows().includes('Tort -2.5 dona'));
  } finally {
    act(() => view?.unmount());
    client.clear();
  }
});
