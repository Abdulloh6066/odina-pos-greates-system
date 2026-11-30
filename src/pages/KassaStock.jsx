import React, { useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import OdinaSelect from '@/components/ui/odina-select';
import KassaStockPrint from '@/components/pos/KassaStockPrint';
import { assignedStockShop, loadAllInventoryItems, loadCakeBalancesWithServer } from '@/lib/cake-stock-shelf';
import { groupShopStock, stockBalanceLabel } from '@/lib/kassa-stock';

export default function KassaStock() {
  const { user, adminShopScope } = useOutletContext();
  const isAdmin = user?.role === 'admin';
  const shopId = isAdmin ? adminShopScope?.ready && adminShopScope.specificShopId : assignedStockShop(user);
  const shopName = isAdmin ? adminShopScope?.shops.find(shop => shop.id === shopId)?.name : user?.shop_name || user?.data?.shop_name;
  return <section className="mx-auto w-full max-w-4xl space-y-5 p-4 sm:p-6">
    <header><h1 className="text-2xl font-semibold">Do‘kon qoldig‘i</h1>
      {shopId && shopName && <p className="text-sm text-muted-foreground">{shopName}</p>}
    </header>
    {shopId ? <ShopStock key={shopId} shopId={shopId} shopName={shopName} user={user} /> :
      <p role="status">{isAdmin ? 'Qoldiqni ko‘rish uchun yuqoridan bitta do‘konni tanlang.' : 'Hisobingizga do‘kon biriktirilmagan.'}</p>}
  </section>;
}

function ShopStock({ shopId, shopName, user }) {
  const [selected, setSelected] = useState('all');
  const scope = [user.id, user.role, shopId];
  const catalog = useQuery({
    queryKey: ['kassa-stock-catalog', ...scope],
    queryFn: () => Promise.all([loadAllInventoryItems(base44.entities.Product), loadAllInventoryItems(base44.entities.Category, 'sort_order')]),
    refetchOnMount: 'always', refetchOnWindowFocus: true,
  });
  const balances = useQuery({
    queryKey: ['kassa-stock-balances', ...scope],
    queryFn: () => loadCakeBalancesWithServer(base44.entities.ProductStock, shopId, 'product',
      (name, payload) => base44.functions.invoke(name, payload), { requireServer: user.role === 'manager' }),
    refetchOnMount: 'always', refetchOnWindowFocus: 'always', refetchInterval: 30_000,
  });
  const refreshBalances = balances.refetch;
  useEffect(() => {
    let timer;
    const unsubscribe = base44.entities.ProductStock.subscribe(event => {
      if (event.data?.location_id && event.data.location_id !== shopId) return;
      clearTimeout(timer);
      timer = setTimeout(() => { void refreshBalances(); }, 200);
    });
    return () => { clearTimeout(timer); unsubscribe(); };
  }, [shopId, refreshBalances]);
  const groups = useMemo(() => catalog.data && balances.data
    ? groupShopStock(catalog.data[0], catalog.data[1], balances.data, shopId) : [], [catalog.data, balances.data, shopId]);
  const category = groups.some(group => group.id === selected) ? selected : 'all';
  const visible = groups.filter(group => group.items.length && (category === 'all' || group.id === category));
  const hasError = catalog.isError || balances.isError;
  return <>
    <div className="flex flex-wrap items-end gap-3">
      <div className="min-w-40 flex-1 space-y-1">
        <label htmlFor="stock-category" className="text-sm font-medium">Kategoriya</label>
        <OdinaSelect id="stock-category" value={category} onChange={e => setSelected(e.target.value)}>
          <option value="all">Barchasi</option>
          {groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
        </OdinaSelect>
      </div>
      <Button variant="outline" className="min-h-11" disabled={catalog.isFetching || balances.isFetching}
        onClick={() => { void catalog.refetch(); void refreshBalances(); }}><RefreshCw aria-hidden="true" />Yangilash</Button>
      <KassaStockPrint shopName={shopName || balances.data?.find(row => row.location_name)?.location_name || shopId}
        categoryName={groups.find(group => group.id === category)?.name || 'Barchasi'}
        groups={visible} disabled={hasError || !visible.length} />
    </div>
    {hasError ? <p role="alert" className="text-destructive">Qoldiqlarni yuklab bo‘lmadi. Qayta yangilang.</p> :
      !catalog.data || !balances.data ? <p role="status">Qoldiqlar yuklanmoqda…</p> :
      visible.length === 0 ? <p role="status">Mahsulotlar topilmadi.</p> :
      visible.map(group => <section key={group.id} className="overflow-hidden rounded-xl border bg-card">
        <h2 className="border-b bg-muted/50 px-4 py-3 text-base font-semibold">{group.name}</h2>
        <ul className="divide-y">{group.items.map(item => <li key={item.id} className="flex items-center justify-between gap-4 px-4 py-3">
          <span className="min-w-0 break-words">{item.name}</span>
          <span className={'shrink-0 text-right font-medium tabular-nums ' + (item.invalid || item.quantity < 0 ? 'text-destructive' : '')}>
            {stockBalanceLabel(item)}
          </span>
        </li>)}</ul>
      </section>)}
  </>;
}
