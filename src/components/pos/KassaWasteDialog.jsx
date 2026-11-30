import React, { useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import WasteBatchDialog from '@/components/waste/WasteBatchDialog';

const payloadOf = (result) => result?.data || result || {};
const messageOf = (error) => error?.response?.data?.error || error?.data?.error || error?.message
  || 'Chiqit ma’lumotlarini yuklab bo‘lmadi.';

// Opens the existing waste workflow for one shop straight from Kassa, so a
// damaged cake leaves stock without being recorded as a sale.
export default function KassaWasteDialog({ open, shopId, onClose, onSaved, onUpdated }) {
  const [context, setContext] = useState(null);
  const [error, setError] = useState('');
  const initial = useMemo(() => ({ location_id: shopId }), [shopId]);

  useEffect(() => {
    if (!open || !shopId) return undefined;
    let cancelled = false;
    setContext(null);
    setError('');
    (async () => {
      try {
        const result = await base44.functions.invoke('waste-ledger', { action: 'get_context' });
        const next = payloadOf(result);
        if (next?.error) throw new Error(next.error);
        if (cancelled) return;
        setContext({
          shops: (next.shops || []).filter((shop) => shop.id === shopId),
          stock_items: (next.stock_items || []).filter((item) => item.location_id === shopId),
        });
      } catch (loadError) {
        if (!cancelled) setError(messageOf(loadError));
      }
    })();
    return () => { cancelled = true; };
  }, [open, shopId]);

  if (!open) return null;

  if (!context) {
    return (
      <Dialog open onOpenChange={(next) => !next && onClose()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display text-xl">Chiqit kiritish</DialogTitle>
            <DialogDescription>Do‘kon qoldig‘i yuklanmoqda…</DialogDescription>
          </DialogHeader>
          {error ? (
            <div className="space-y-3">
              <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>
              <Button variant="outline" onClick={onClose} className="min-h-11 rounded-xl">Yopish</Button>
            </div>
          ) : (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Yuklanmoqda…
            </p>
          )}
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <WasteBatchDialog
      open
      initial={initial}
      shops={context.shops}
      stockItems={context.stock_items}
      onClose={onClose}
      onSaved={onSaved}
      onUpdated={onUpdated}
    />
  );
}