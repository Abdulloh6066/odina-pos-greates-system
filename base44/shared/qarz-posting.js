// Draft service for online, same-shop repayment. It writes only the original
// receivable and the receiving shift. It never calls checkout or inventory.
// Requires conditional updateMany at both storage boundaries and an interlock
// with refund and shift-close before it can be exposed to cashiers.
import { claimQarzBalance, prepareQarzRepayment, qarzRepaymentShiftIncrement, sameQarzPayment } from './qarz-repayment.js';

const SHIFT_FIELD = 'qarz_payment_journal';
const SALE_FIELD = 'qarz_payment_journal';
const pending = () => Object.assign(new Error('Qarz to‘lovi yakunlanmagan. Shu to‘lovni qayta tekshiring.'), { status: 503 });
const conflict = () => Object.assign(new Error('To‘lov kaliti boshqa to‘lovga tegishli.'), { status: 409 });
const getJournal = (raw) => {
  if (raw === undefined || raw === null || raw === '') return Object.create(null);
  const value = JSON.parse(raw);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw pending();
  return Object.assign(Object.create(null), value);
};
const rawPredicate = (raw) => raw === undefined ? { $exists: false } : raw;
const matched = (result) => Boolean(result?.success && Number(result.updated) === 1);

export async function postQarzRepayment(service, actor, request, now = () => new Date().toISOString()) {
  const sales = service.entities.Sale;
  const shifts = service.entities.Shift;
  for (let n = 0; n < 18; n++) {
    const [sale, shift] = await Promise.all([sales.get(request?.sale_id), shifts.get(request?.shift_id)]);
    const proposed = prepareQarzRepayment({ actor, shift, sale, request, postedAt: now() });
    const key = proposed.key;
    const saleOps = getJournal(sale[SALE_FIELD]);
    const shiftOps = getJournal(shift[SHIFT_FIELD]);
    const s = saleOps[key], h = shiftOps[key];
    if ((s && !sameQarzPayment(s, proposed)) || (h && !sameQarzPayment(h, proposed))) throw conflict();
    const intent = h || s || proposed;

    // Completed replays return the balance after the original post even if
    // later payments or a refund changed the balance.
    if (h?.status === 'completed' && s?.status === 'completed') return {
      ...h, status: 'completed', remaining_balance: s.remaining_balance,
    };
    if (h?.status === 'rejected' && s?.status === 'rejected') {
      throw Object.assign(new Error('Qarz qoldig‘i o‘zgargan. To‘lov yozilmadi.'), { status: 409 });
    }
    if (shift.status !== 'open') throw pending();

    if (!h && !s) {
      claimQarzBalance(sale, shift, intent);
      const origin = await shifts.get(sale.shift_id);
      if (!origin?.sale_request_keys?.includes(`sale-completed:${sale.idempotency_key}`)) throw pending();
      shiftOps[key] = { ...intent, status: 'reserved' };
      await shifts.updateMany({ id: shift.id, status: 'open', user_id: actor.id,
        [SHIFT_FIELD]: rawPredicate(shift[SHIFT_FIELD]) },
      { $set: { [SHIFT_FIELD]: JSON.stringify(shiftOps) } });
      continue;
    }

    if (h?.status === 'reserved' && !s) {
      // A terminal rejection must be claimed on Sale before releasing the
      // shift reservation. That CAS prevents a concurrent retry from posting.
      if (sale.qarz_pending_operation) throw pending();
      let balance;
      try { balance = claimQarzBalance(sale, shift, intent); }
      catch {
        saleOps[key] = { ...intent, status: 'rejected' };
        await sales.updateMany({ id: sale.id, status: sale.status,
          qarz_pending_operation: rawPredicate(sale.qarz_pending_operation),
          [SALE_FIELD]: rawPredicate(sale[SALE_FIELD]) },
        { $set: { [SALE_FIELD]: JSON.stringify(saleOps) } });
        continue;
      }
      saleOps[key] = { ...intent, status: 'reserved', remaining_balance: balance.remainingBalance };
      await sales.updateMany({ id: sale.id, status: 'completed',
        qarz_balance: balance.expectedBalance, qarz_pending_operation: rawPredicate(sale.qarz_pending_operation),
        [SALE_FIELD]: rawPredicate(sale[SALE_FIELD]) },
      { $set: { qarz_pending_operation: key, [SALE_FIELD]: JSON.stringify(saleOps) } });
      continue;
    }

    if (h?.status === 'reserved' && s?.status === 'rejected') {
      shiftOps[key] = { ...h, status: 'rejected' };
      await shifts.updateMany({ id: shift.id, status: 'open', user_id: actor.id,
        [SHIFT_FIELD]: rawPredicate(shift[SHIFT_FIELD]) },
      { $set: { [SHIFT_FIELD]: JSON.stringify(shiftOps) } });
      continue;
    }

    if (h?.status === 'reserved' && s?.status === 'reserved' && sale.qarz_pending_operation === key) {
      shiftOps[key] = { ...intent, status: 'tender_posted' };
      await shifts.updateMany({ id: shift.id, status: 'open', user_id: actor.id,
        [SHIFT_FIELD]: rawPredicate(shift[SHIFT_FIELD]) },
      { $inc: qarzRepaymentShiftIncrement(intent), $set: { [SHIFT_FIELD]: JSON.stringify(shiftOps) } });
      continue;
    }

    if (h?.status === 'tender_posted' && s?.status === 'reserved' && sale.qarz_pending_operation === key) {
      saleOps[key] = { ...s, status: 'completed' };
      await sales.updateMany({ id: sale.id, status: 'completed', qarz_pending_operation: key,
        [SALE_FIELD]: rawPredicate(sale[SALE_FIELD]) }, { $set: {
        qarz_balance: s.remaining_balance, qarz_pending_operation: '', [SALE_FIELD]: JSON.stringify(saleOps),
      } });
      continue;
    }

    if (h?.status === 'tender_posted' && s?.status === 'completed') {
      shiftOps[key] = { ...h, status: 'completed' };
      const result = await shifts.updateMany({ id: shift.id, status: 'open', user_id: actor.id,
        [SHIFT_FIELD]: rawPredicate(shift[SHIFT_FIELD]) },
      { $set: { [SHIFT_FIELD]: JSON.stringify(shiftOps) } });
      if (matched(result)) return { ...shiftOps[key], remaining_balance: s.remaining_balance };
      continue;
    }
    throw pending();
  }
  throw pending();
}
