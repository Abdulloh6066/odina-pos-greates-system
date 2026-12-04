import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import React from 'react';
import { act, create } from 'react-test-renderer';
import ts from 'typescript';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import * as shelf from '../lib/cake-stock-shelf.js';
import * as catalog from '../lib/shop-category.js';
import { stockBalanceLabel } from '../lib/kassa-stock.js';

test('3D + opens live negative stock for the chosen shop and returns to inventory', async () => {
  const user = { id: 'clerk', role: 'cashier', shop_id: 'a', shop_name: 'Do‘kon A' };
  const context = { user };
  const stores = ['a', 'b'].map(id => ({ id, name: id, active: true, location_type: 'shop' }));
  const reads = [];
  const data = {
    Shop: stores, Category: [], Product: [{ id: 'cake', name: 'Tort' }], Ingredient: [],
    ProductStock: [
      { location_id: 'a', product_id: 'cake', quantity: -2.5, unit: 'piece' },
      { location_id: 'a', product_id: 'zero', quantity: 0, unit: 'piece' },
      { location_id: 'a', product_id: 'plus', quantity: 4, unit: 'piece' },
      { location_id: 'b', product_id: 'cake', quantity: -8, unit: 'piece' },
    ],
    IngredientStock: [{ location_id: 'a', ingredient_id: 'milk', ingredient_name: 'Sut', quantity: -75, unit: 'ml' }],
  };
  const entities = Object.fromEntries(Object.entries(data).map(([name, rows]) => [name, {
    list: async () => rows,
    filter: async ({ location_id }) => { reads.push([name, location_id]); return rows.filter(row => row.location_id === location_id); },
    subscribe: () => () => {},
  }]));
  const element = tag => ({ children, ...props }) => React.createElement(tag, props, children);
  const modules = {
    react: { ...React, default: React }, 'react-router-dom': { useOutletContext: () => context },
    '@tanstack/react-query': { useQuery }, '@/api/base44Client': { base44: { entities, functions: {
      invoke: async (name, body) => { assert.equal(name, 'warehouse-stock'); assert.equal(body.action, 'list_balances'); return { data: { rows: [] } }; },
    } } },
    '@/lib/cake-stock-shelf': shelf, '@/lib/kassa-stock': { stockBalanceLabel },
    '@/lib/shop-category': catalog, '@/components/ui/button': { Button: element('button') },
    '@/components/products/CakeStockShelf': { default: element('stock-shelf') },
    '@/components/PageHeader': { default: () => null },
  };
  function load(file) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    const result = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    const exports = {};
    const require = name => {
      if (name in modules) return modules[name];
      if (name === 'lucide-react' || name.startsWith('@/components/')) return new Proxy({}, { get: () => () => null });
      if (name.endsWith('.css') || ['@/lib/pos', '@/lib/odina-dialog', '@/lib/product-photos', '@/lib/shop-pricing'].includes(name)) return {};
      throw Error('Unexpected dependency: ' + name);
    };
    vm.runInNewContext(result.outputText, { exports, require, setTimeout, clearTimeout });
    return exports;
  }
  modules['@/hooks/useShopProductBalances'] = load('../hooks/useShopProductBalances.js');
  modules['@/components/products/NegativeStockList'] = load('../components/products/NegativeStockList.jsx');
  const Page = load('../pages/Products.jsx').default;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const page = () => React.createElement(QueryClientProvider, { client }, React.createElement(Page));
  const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  let view;
  const click = name => act(async () => view.root.findAllByType('button').find(node => node.children.includes(name)).props.onClick());
  const numbers = () => view.root.findAllByType('li').map(row => row.findByType('strong').children.join(''));
  try {
    await act(async () => { view = create(page()); });
    await click('Manfiy qoldiq'); await settle();
    assert.deepEqual(numbers(), ['-2.5 dona', '-75 ml']);
    assert.deepEqual(reads, [['ProductStock', 'a'], ['IngredientStock', 'a']]);
    user.role = 'admin';
    context.adminShopScope = { isAdmin: true, ready: true, specificShopId: 'b', shops: stores };
    await act(async () => view.update(page())); await settle();
    assert.deepEqual(numbers(), ['-8 dona']);
    assert.ok(view.root.findAllByType('p').some(p => p.children.includes('Manfiy qoldiq yo‘q.')));
    context.adminShopScope.specificShopId = '';
    await act(async () => view.update(page()));
    assert.deepEqual(numbers(), []);
    assert.equal(reads.length, 4);
    await click('Kirim va qoldiq');
    assert.equal(view.root.findAllByType('stock-shelf').length, 1);
  } finally { if (view) act(() => view.unmount()); client.clear(); }
});
