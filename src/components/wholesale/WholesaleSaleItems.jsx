import React, { useEffect, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { wholesaleCall } from '@/hooks/useWholesalePage';
import { formatUZS } from '@/lib/pos';

function ProductPicker({ sourceId, lines, onPick, onClose }) {
  const [input, setInput] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSearch(input.trim()), 200);
    return () => clearTimeout(timer);
  }, [input]);
  const catalog = useInfiniteQuery({
    queryKey: ['wholesale-product-picker', sourceId, search],
    initialPageParam: null,
    queryFn: ({ pageParam }) => wholesaleCall({ action: 'catalog', source_id: sourceId, search, cursor: pageParam }),
    getNextPageParam: page => page.has_more ? page.next_cursor : undefined,
  });
  const options = catalog.data?.pages.flatMap(page => page.items).filter(product =>
    product.list_ready && product.unit_price > 0 && !lines.some(line => line.product.id === product.id)) || [];
  return <div className="space-y-2 rounded-xl border p-3">
    <Input autoFocus aria-label="Qo‘shiladigan mahsulotni qidirish" placeholder="Mahsulotni qidiring…" value={input} onChange={e => setInput(e.target.value)} />
    <div className="max-h-48 overflow-y-auto">
      {options.map(product => <Button key={product.id} type="button" variant="ghost" className="flex w-full justify-between gap-3" onClick={() => onPick(product)}>
        <span className="truncate">{product.name}</span>
        <span className="shrink-0 text-xs text-muted-foreground">{formatUZS(product.unit_price)} / {product.wholesale_unit === 'piece' ? 'dona' : 'list'}</span>
      </Button>)}
      {catalog.isLoading && <p role="status">Yuklanmoqda…</p>}
      {catalog.isError && <Button type="button" variant="outline" onClick={() => catalog.refetch()}>Qayta yuklash</Button>}
      {!options.length && !catalog.isFetching && !catalog.isError && <p className="text-sm text-muted-foreground">Qo‘shish uchun mahsulot topilmadi.</p>}
      {catalog.hasNextPage && <Button type="button" variant="outline" disabled={catalog.isFetchingNextPage} onClick={() => catalog.fetchNextPage()}>Yana mahsulotlar</Button>}
    </div>
    <Button type="button" variant="ghost" onClick={onClose}>Tanlashni yopish</Button>
  </div>;
}

export default function WholesaleSaleItems({ lines, setLines, sourceId, branchSale }) {
  const [picking, setPicking] = useState(false);
  const total = lines.reduce((sum, line) => sum + Math.round(Number(line.quantity) * line.product.unit_price), 0);
  return <div className="space-y-3">
    {lines.map(({ product, quantity }) => {
      const unit = product.wholesale_unit === 'piece' ? 'dona' : 'list';
      const step = unit === 'dona' ? 1 : 0.5;
      return <div key={product.id} className="flex items-end gap-2 rounded-xl border p-3">
        <div className="min-w-0 flex-1">
          <label htmlFor={'qty-' + product.id} className="block font-medium">{product.name}</label>
          <p className="text-xs text-muted-foreground">{formatUZS(product.unit_price)} / {unit}</p>
        </div>
        <div className="w-24">
          <span className="text-xs text-muted-foreground">Miqdor ({unit})</span>
          <Input id={'qty-' + product.id} aria-label={product.name + ' miqdori (' + unit + ')'} type="number" min={step} max="10000" step={step} value={quantity}
            onChange={e => { const value = e.target.value; setLines(rows => rows.map(row => row.product.id === product.id ? { ...row, quantity: value } : row)); }} />
        </div>
        {lines.length > 1 && <Button type="button" variant="ghost" aria-label={product.name + 'ni olib tashlash'} onClick={() => setLines(rows => rows.filter(row => row.product.id !== product.id))}>×</Button>}
      </div>;
    })}
    {branchSale && lines.length < 50 && (picking
      ? <ProductPicker sourceId={sourceId} lines={lines} onClose={() => setPicking(false)} onPick={product => {
        setLines(rows => rows.some(row => row.product.id === product.id) ? rows : [...rows, { product, quantity: '1' }]);
        setPicking(false);
      }} />
      : <Button type="button" variant="outline" onClick={() => setPicking(true)}>+ Mahsulot qo‘shish</Button>)}
    {lines.length > 1 && <p className="font-semibold">Jami: {formatUZS(total)}</p>}
  </div>;
}
