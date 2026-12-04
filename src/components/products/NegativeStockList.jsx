import React, { useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { useShopBalances } from '@/hooks/useShopProductBalances';
import { assignedStockShop } from '@/lib/cake-stock-shelf';
import { stockBalanceLabel } from '@/lib/kassa-stock';

function NegativeBalances({ user, shopId, kind, catalog, title }) {
  const balances = useShopBalances(user, shopId, kind);
  const items = useMemo(() => {
    const names = new Map(catalog.map(item => [item.id, item.name]));
    const byItem = new Map();
    for (const row of balances.data || []) {
      const id = kind === 'product' ? row.product_id : row.ingredient_id;
      if (!id || row.location_id !== shopId) continue;
      const quantity = Number(row.quantity);
      // Duplicate rows have no single confirmed balance, as in the main stock list.
      if (byItem.has(id) || !Number.isFinite(quantity) || quantity >= 0) byItem.set(id, null);
      else byItem.set(id, { id, quantity, unit: row.unit || 'piece',
        name: names.get(id) || row.product_name || row.ingredient_name || id });
    }
    return [...byItem.values()].filter(Boolean).sort((a, b) => a.name.localeCompare(b.name, 'uz', { numeric: true }));
  }, [balances.data, catalog, kind, shopId]);
  return <section className="overflow-hidden rounded-xl border bg-card">
    <h3 className="border-b bg-muted/50 px-4 py-3 font-semibold">{title}</h3>
    {balances.isError ? <div role="alert" className="flex items-center justify-between gap-3 p-4">
      Qoldiqlarni yuklab bo‘lmadi.<Button variant="outline" onClick={() => balances.refetch()}>Qayta yuklash</Button>
    </div> : !balances.data ? <p role="status" className="p-4">Qoldiqlar yuklanmoqda…</p> :
      items.length === 0 ? <p role="status" className="p-4 text-muted-foreground">Manfiy qoldiq yo‘q.</p> :
      <ul className="divide-y">{items.map(item => <li key={item.id} className="flex items-baseline justify-between gap-4 px-4 py-3">
        <span className="min-w-0 break-words">{item.name}</span>
        <strong className="shrink-0 tabular-nums text-destructive">{stockBalanceLabel(item)}</strong>
      </li>)}</ul>}
  </section>;
}

export default function NegativeStockList({ user, shopScope, shops, products, ingredients }) {
  const admin = user?.role === 'admin';
  const shopId = admin ? shopScope?.ready && shopScope.specificShopId : assignedStockShop(user);
  const shopName = (shopScope?.shops || shops).find(shop => shop.id === shopId)?.name
    || (!admin && (user?.shop_name || user?.data?.shop_name));
  if (!shopId) return <p role="status">{admin ? 'Manfiy qoldiqni ko‘rish uchun yuqoridan bitta do‘konni tanlang.' : 'Hisobingizga do‘kon biriktirilmagan.'}</p>;
  return <section key={shopId} aria-label="Manfiy qoldiq" className="max-w-4xl space-y-4">
    <header><h2 className="text-xl font-semibold">Manfiy qoldiq</h2>
      {shopName && <p className="text-sm text-muted-foreground">{shopName}</p>}</header>
    <NegativeBalances user={user} shopId={shopId} kind="product" catalog={products} title="Tayyor mahsulotlar" />
    <NegativeBalances user={user} shopId={shopId} kind="ingredient" catalog={ingredients} title="Masalliqlar va qadoqlar" />
  </section>;
}
