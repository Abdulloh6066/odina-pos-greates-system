import React, { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import OdinaSelect from '@/components/ui/odina-select';
import KassaStockPrint from '@/components/pos/KassaStockPrint';
import { groupClosingStock } from '@/lib/kassa-stock';
import { formatUzbekistanDateTime } from '@/lib/uzbekistan-time';

export default function ShiftStockPrintDialog({ shift, rows, products, categories, reprint = false, onClose }) {
  const [category, setCategory] = useState('all');
  const groups = useMemo(() => groupClosingStock(shift, rows, products, categories), [shift, rows, products, categories]);
  const printable = Boolean(shift.closed_at && groups?.length);
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{reprint ? 'Yopilishdagi do‘kon qoldig‘i' : 'Smena yopildi'}</DialogTitle>
        <DialogDescription>{shift.shop_name} · {formatUzbekistanDateTime(shift.closed_at)}</DialogDescription>
      </DialogHeader>
      {printable ? <>
        <p>Do‘kon qoldig‘ini chop etasizmi? Har bir kategoriya alohida varaqdan boshlanadi.</p>
        {reprint && groups.length > 1 && <label className="space-y-1 text-sm">
          <span>Kategoriya</span>
          <OdinaSelect aria-label="Chop etiladigan kategoriya" value={category} onChange={event => setCategory(event.target.value)}>
            <option value="all">Barchasi</option>
            {groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
          </OdinaSelect>
        </label>}
      </> : <p role="status">{groups?.length === 0 ? 'Yopilishda do‘konda mahsulot qoldig‘i bo‘lmagan.'
        : 'Yopilishdagi qoldiq to‘liq mavjud emas. Smenalar tarixidan qayta tekshiring.'}</p>}
      <DialogFooter className="flex-wrap gap-2">
        <Button type="button" variant="outline" className="min-h-11" onClick={onClose}>{printable ? 'Hozir emas' : 'Yopish'}</Button>
        {printable && <KassaStockPrint shopName={shift.shop_name} closedAt={shift.closed_at} onPrinted={onClose}
          groups={category === 'all' ? groups : groups.filter(group => group.id === category)} />}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
