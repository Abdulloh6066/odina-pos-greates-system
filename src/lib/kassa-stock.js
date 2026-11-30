import { allStockProducts } from './cake-stock-shelf.js';
import { categoryForShop } from './shop-category.js';
import { formatInventoryQuantity } from './stock-quantity.js';

export function stockBalanceLabel(item) {
  if (item.invalid) return 'Qoldiqni tekshiring';
  if (item.quantity == null) return 'Sanoq kiritilmagan';
  const unit = { piece: 'dona', sheet: 'list' }[item.unit] || item.unit;
  return formatInventoryQuantity(item.quantity) + ' ' + unit;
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
