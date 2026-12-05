// Pure state transitions for the Qarz posting service. Invoke under durable
// compare-and-set claims; never treat this planner as a database transaction.
const TENDER = Object.freeze({
  cash: 'cash_sales', bank_card: 'uzcard_sales', uzcard: 'uzcard_sales', humo: 'humo_sales',
  online: 'online_sales', click: 'online_sales', payme: 'online_sales', bank_transfer: 'bank_transfer_sales',
});
const integer = (amount) => Number.isSafeInteger(amount) && amount >= 0;
const conflict = (message, status = 409) => Object.assign(new Error(message), { status });
const text = (value) => typeof value === 'string' && value.length > 0;

export function prepareQarzRepayment({ actor, shift, sale, request, postedAt }) {
  if (!actor || !['cashier', 'manager', 'admin'].includes(actor.role) || !text(actor.id)
    || !shift || shift.user_id !== actor.id || !text(shift.shop_id)
    || (actor.role !== 'admin' && actor.shop_id !== shift.shop_id)
    || sale?.shop_id !== shift.shop_id) {
    throw conflict('Bu savdo yoki smena sizga tegishli emas.', 403);
  }
  if (!text(sale.id) || !text(sale.customer_id) || !text(shift.id)
    || request?.sale_id !== sale.id || request.shift_id !== shift.id
    || !/^[A-Za-z0-9_-]{20,100}$/.test(request.key || '')
    || !Object.hasOwn(TENDER, request.method)
    || !integer(request.amount) || request.amount === 0
    || !text(postedAt) || !Number.isFinite(Date.parse(postedAt))) {
    throw conflict('Qarz to‘lovi ma’lumotlari noto‘g‘ri.', 400);
  }
  return {
    key: request.key,
    sale_id: sale.id, customer_id: sale.customer_id, shop_id: shift.shop_id,
    shift_id: shift.id, employee_id: actor.id, payment_method: request.method,
    amount: request.amount, posted_at: postedAt,
  };
}

// Verify a durable prior intent before evaluating new-payment balance rules.
// Replays after refund/close still return the original result, not a new post.
export function sameQarzPayment(saved, next) {
  return ['key', 'sale_id', 'customer_id', 'shop_id', 'shift_id', 'employee_id',
    'payment_method', 'amount'].every(field => saved?.[field] === next?.[field]);
}

export function claimQarzBalance(sale, shift, intent) {
  if (shift.status !== 'open' || sale.status !== 'completed'
    || !integer(sale.qarz_balance) || !integer(sale.qarz_amount_at_sale)
    || sale.qarz_balance > sale.qarz_amount_at_sale || intent.amount > sale.qarz_balance) {
    throw conflict('Qarz qoldig‘i o‘zgargan yoki smena yopilgan.');
  }
  if (sale.qarz_pending_operation) throw conflict('Oldingi to‘lov yakunlanmagan.');
  return { expectedBalance: sale.qarz_balance, remainingBalance: sale.qarz_balance - intent.amount };
}

export function qarzRepaymentShiftIncrement(intent) {
  const { payment_method: method, amount } = intent;
  if (!Object.hasOwn(TENDER, method) || !integer(amount) || amount === 0) {
    throw conflict('Qarz to‘lovi noto‘g‘ri.', 400);
  }
  // Existing tender totals feed shift settlement. The separate Qarz subtotal
  // lets the UI and reports distinguish collections from new sales.
  return {
    [TENDER[method]]: amount,
    ...(method === 'cash' ? { expected_cash: amount } : {}),
    qarz_collected_total: amount,
  };
}
