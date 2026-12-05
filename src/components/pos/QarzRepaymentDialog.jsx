import React, { useState } from 'react';
import { base44 } from '@/api/base44Client';
import CustomerLookup from '@/components/customers/CustomerLookup';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatUZS, PAYMENT_METHODS } from '@/lib/pos';

const responseError = (error) => error?.response?.data?.error || error?.message || 'Server qayta tekshirilishi kerak.';
export default function QarzRepaymentDialog({ shift, onClose, onPosted }) {
  const storageKey = `odina:qarz:${shift.user_id}:${shift.id}`;
  const [attempt, setAttempt] = useState(() => {
    try { return JSON.parse(localStorage.getItem(storageKey)); } catch { return null; }
  });
  const [phone, setPhone] = useState('');
  const [customer, setCustomer] = useState(null);
  const [debts, setDebts] = useState(null);
  const [debt, setDebt] = useState(null);
  const [method, setMethod] = useState('cash');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const find = async () => {
    if (!customer?.id || busy || attempt) return;
    setBusy(true); setMessage(''); setDebts(null); setDebt(null);
    try {
      const result = await base44.functions.invoke('complete-sale', {
        action: 'qarz_open', shift_id: shift.id, customer_id: customer.id,
      });
      setDebts(result.data.debts || []);
    } catch (error) { setMessage(responseError(error)); }
    finally { setBusy(false); }
  };
  const pay = async () => {
    if (busy) return;
    const value = Number(amount);
    if (!attempt && (!debt || !Number.isSafeInteger(value) || value < 1 || value > debt.qarz_balance)) return;
    setBusy(true); setMessage('');
    try {
      const request = attempt || {
        action: 'qarz_repay', shift_id: shift.id, sale_id: debt.id,
        key: crypto.randomUUID(), method, amount: value,
      };
      if (!attempt) {
        localStorage.setItem(storageKey, JSON.stringify(request));
        setAttempt(request);
      }
      const result = await base44.functions.invoke('complete-sale', request);
      if (result.data?.operation?.status !== 'completed') throw new Error('To‘lov tasdiqlanmadi.');
      localStorage.removeItem(storageKey);
      setAttempt(null); setDebt(null); setDebts(null);
      onPosted(result.data.shift);
      setMessage(`Saqlandi: ${formatUZS(request.amount)}. Qarz qoldig‘i: ${formatUZS(result.data.operation.remaining_balance)}.`);
    } catch (error) {
      const data = error?.response?.data;
      if (data?.qarz_no_write === true) {
        localStorage.removeItem(storageKey);
        setAttempt(null); setDebt(null); setDebts(null);
        setMessage(responseError(error));
      } else setMessage(`${responseError(error)} Qayta pul olmang; shu to‘lovni tekshiring.`);
    } finally { setBusy(false); }
  };

  return <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
      <DialogHeader><DialogTitle>Qarz to‘lash</DialogTitle></DialogHeader>
      {!attempt && <>
        <CustomerLookup phone={phone} onPhoneChange={(value) => { setPhone(value); setCustomer(null); setDebts(null); setDebt(null); }} onMatch={setCustomer} disabled={busy} />
        <Button type="button" variant="outline" onClick={find} disabled={!customer || busy}>Qarzlarni ko‘rish</Button>
        {debts?.length === 0 && <p>Bu do‘konda ochiq qarz yo‘q.</p>}
        {debts?.map((item) => <Button type="button" key={item.id} variant={debt?.id === item.id ? 'default' : 'outline'} disabled={busy}
          onClick={() => { setDebt(item); setAmount(String(item.qarz_balance)); }}>{item.sale_number} · {formatUZS(item.qarz_balance)}</Button>)}
        {debt && <>
          <Input aria-label="To‘lov summasi" type="number" inputMode="numeric" min="1" step="1" max={debt.qarz_balance}
            value={amount} disabled={busy} onChange={(e) => setAmount(e.target.value)} />
          <select aria-label="To‘lov usuli" className="rounded-md border px-3 py-2" value={method} disabled={busy} onChange={(e) => setMethod(e.target.value)}>
            {PAYMENT_METHODS.filter(m => ['cash','bank_card','uzcard','humo','online','click','payme','bank_transfer'].includes(m.id))
              .map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </>}
      </>}
      {message && <p role="status" className="text-sm">{message}</p>}
      {(attempt || debt) && <Button type="button" onClick={pay} disabled={busy || (!attempt && (!Number.isSafeInteger(Number(amount)) || Number(amount) < 1 || Number(amount) > debt.qarz_balance))}>
        {attempt ? 'Saqlangan to‘lovni tekshirish' : `${formatUZS(Number(amount))} qabul qilish`}
      </Button>}
    </DialogContent>
  </Dialog>;
}
