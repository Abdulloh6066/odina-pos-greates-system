import { allStockProducts } from './cake-stock-shelf.js';
import { categoryForShop } from './shop-category.js';
import { formatInventoryQuantity } from './stock-quantity.js';

export function stockBalanceLabel(item) {
  if (item.invalid) return 'Qoldiqni tekshiring';
  if (item.quantity == null) return 'Sanoq kiritilmagan';
  const unit = { piece: 'dona', sheet: 'list' }[item.unit] || item.unit;
  return formatInventoryQuantity(item.quantity) + ' ' + unit;
}

// Print saved balances only. Old closures may have quantities but no saved category.
export function groupClosingStock(shift, rows, products = [], categories = []) {
  if (!shift?.id || !shift.shop_id || !Array.isArray(rows) || shift.stock_count_completed === false
    || (shift.stock_snapshot_count != null && Number(shift.stock_snapshot_count) !== rows.length)) return null;
  const byProduct = new Map(products.map(product => [product.id, product]));
  const names = new Map(categories.map(category => [category.id, category.name]));
  const groups = new Map();
  const seen = new Set();
  for (const row of rows) {
    if (!row || row.shift_id !== shift.id || row.shop_id !== shift.shop_id || !row.product_id || seen.has(row.product_id)
      || row.expected_quantity == null || row.expected_quantity === '' || !Number.isFinite(Number(row.expected_quantity))) return null;
    seen.add(row.product_id);
    const product = byProduct.get(row.product_id);
    const categoryId = row.category_id_snapshot ?? categoryForShop(product, shift.shop_id);
    const name = row.category_name_snapshot || names.get(categoryId)
      || (categoryId === product?.category_id && product?.category_name)
      || (product ? 'Kategoriyasiz' : 'Kategoriya saqlanmagan');
    const id = categoryId || name;
    if (!groups.has(id)) groups.set(id, { id, name, items: [] });
    groups.get(id).items.push({ id: row.product_id, name: row.product_name_snapshot || row.product_id,
      quantity: Number(row.expected_quantity), unit: row.unit || 'piece' });
  }
  const byName = (a, b) => a.name.localeCompare(b.name, 'uz', { numeric: true });
  for (const group of groups.values()) group.items.sort(byName);
  return [...groups.values()].sort(byName);
}

// Keep every recorded balance at this location, even if its product was later retired.
// Also list stock-tracked catalog items that still await their first count.
export function groupShopStock(products, categories, balances, shopId) {
  if (!shopId) return [];
  const byProduct = new Map(products.map(product => [product.id, product]));
  const categoryNames = new Map(categories.map(category => [category.id, category.name]));
  const rows = new Map();
  const groups = new Map();
  for (const category of categories) {
    if (category.active !== false && !category.hidden_shop_ids?.includes(shopId)) {
      groups.set(category.id, { id: category.id, name: category.name, items: [] });
    }
  }
  for (const product of allStockProducts(products, categories, shopId)) {
    if (product.active !== false) rows.set(product.id, { id: product.id, name: product.name, quantity: null });
  }
  for (const stock of balances) {
    if (stock.location_id !== shopId || !stock.product_id) continue;
    const id = stock.product_id;
    const duplicate = rows.get(id)?.counted;
    const quantity = stock.quantity == null || stock.quantity === '' ? NaN : Number(stock.quantity);
    rows.set(id, { id, name: byProduct.get(id)?.name || stock.product_name || id,
      counted: true, invalid: duplicate || !Number.isFinite(quantity), quantity, unit: stock.unit || 'piece' });
  }
  for (const row of rows.values()) {
    const product = byProduct.get(row.id);
    const id = categoryForShop(product, shopId) || '__uncategorized';
    if (!groups.has(id)) groups.set(id, { id, name: categoryNames.get(id) || product?.category_name || 'Kategoriyasiz', items: [] });
    groups.get(id).items.push(row);
  }
  for (const group of groups.values()) group.items.sort((a, b) => a.name.localeCompare(b.name, 'uz', { numeric: true }));
  return [...groups.values()];
}
