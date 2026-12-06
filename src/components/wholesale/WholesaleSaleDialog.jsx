import React, { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import WholesaleBuyerFields from '@/components/wholesale/WholesaleBuyerFields';
import WholesaleSaleItems from '@/components/wholesale/WholesaleSaleItems';
import { wholesaleCall } from '@/hooks/useWholesalePage';
import { formatUZS } from '@/lib/pos';

const ODINA_CENTRAL_SHOP_ID = '6a96f0a4ecc85c2fc57f3173';

export default function WholesaleSaleDialog({ selection, sourceId, branches, onClose, onSaved }) {
  const [sale, setSale] = useState(selection.sale || null);
  const [form, setForm] = useState(() => ({
    buyer_type: 'branch',
    buyer_id: branches.find(branch => branch.id === ODINA_CENTRAL_SHOP_ID)?.id || '',
    buyer_name: '',
    payment_method: 'cash',
  }));
  const [lines, setLines] = useState(() => selection.product ? [{ product: selection.product, quantity: '1' }] : []);
  const multiple = sale ? Boolean(sale.items?.length) : lines.length > 1;
  const unitLabel = (sale?.unit || lines[0]?.product.wholesale_unit) === 'piece' ? 'dona' : 'list';
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const act = async action => {
    if (busy) return;
    setBusy(true); setError('');
    try {
      let result = await wholesaleCall(action === 'prepare'
        ? { action, source_id: sourceId, ...form, items: lines.map(line => ({ product_id: line.product.id, quantity: Number(line.quantity) })) }
        : { action, sale_id: sale.id });
      while (action === 'confirm' && result.sale?.status === 'processing') {
        const progress = result.sale.completed_line_count;
        setSale(result.sale);
        result = await wholesaleCall({ action, sale_id: sale.id });
        if (result.sale?.status === 'processing' && !(result.sale.completed_line_count > progress)) {
          throw new Error('Savdoni davom ettirish uchun shu hujjatni qayta oching.');
        }
      }
      if (action === 'prepare') { setSale(result.sale); onSaved(); }
      else { onSaved(); onClose(); }
    } catch (e) {
      setError(e?.response?.data?.error || e.message);
      const status = e?.response?.status || e?.status;
      if (action === 'prepare' && (!status || status >= 500)) setUncertain(true);
      if (action === 'confirm') setSale(current => ({ ...current, status: 'processing' }));
    }
    finally { setBusy(false); }
  };
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}><DialogContent>
    <DialogHeader><DialogTitle>{multiple ? 'Filialga mahsulot sotish' : (sale?.product_name || lines[0]?.product.name) + ' · ' + unitLabel + ' savdosi'}</DialogTitle></DialogHeader>
    {sale ? <div className="space-y-2">
      <p className="font-semibold">{sale.buyer_type === 'event' && 'To‘y va bazmlar · '}{sale.buyer_name}</p>
      {(sale.items || [sale]).map(line => <p key={line.product_id}>{line.product_name} · {line.quantity} {line.unit === 'piece' ? 'dona' : 'list'} × {formatUZS(line.unit_price)} = {formatUZS(line.total)}</p>)}
      <p className="text-xl font-bold">Jami: {formatUZS(sale.total)}</p>
      <p>To‘lov: {sale.payment_method === 'cash' ? 'Naqd pul' : 'Bank o‘tkazmasi'}</p>
      <p className="text-sm text-muted-foreground">Faqat pul qabul qilingach tasdiqlang. Qoldiq ishlab chiqarish omboridan ayriladi.{sale.buyer_type === 'branch' ? ' Filial mahsulotni Transferlar orqali qabul qiladi.' : ''}</p>
    </div> : <fieldset disabled={busy || uncertain} className="space-y-4">
      <WholesaleBuyerFields form={form} setForm={setForm} branches={branches} multiple={multiple} />
      <WholesaleSaleItems lines={lines} setLines={setLines} sourceId={sourceId} branchSale={form.buyer_type === 'branch'} />
    </fieldset>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {uncertain && <p className="text-sm">Natija noaniq. Oynani yoping va savdolar tarixidan tayyorlangan hujjatni tekshiring; yangi savdo boshlamang.</p>}
    <div className="flex flex-wrap justify-end gap-2">
      {sale?.status === 'draft' && <Button variant="outline" disabled={busy} onClick={() => act('cancel')}>Hujjatni bekor qilish</Button>}
      <Button variant="outline" disabled={busy} onClick={onClose}>Yopish</Button>
      <Button disabled={busy || uncertain} onClick={() => act(sale ? 'confirm' : 'prepare')}>
        {busy ? 'Kutilmoqda…' : sale ? (sale.status === 'processing' ? 'Natijani tekshirish' : 'Sotuvni tasdiqlash') : 'Hisoblash'}
      </Button>
    </div>
  </DialogContent></Dialog>;
}