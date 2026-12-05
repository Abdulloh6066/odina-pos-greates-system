export const QARZ_METHOD = 'debt';

/**
 * Validate a proposed pay-later sale against the server-computed total.
 * Return only actual tenders for cash/settlement calculations; keep the debt
 * allocation separate to preserve the original receivable and audit trail.
 */
export function splitQarzCheckout(total, allocations, customerId, allowedTenderMethods) {
  if (!Number.isSafeInteger(total) || total < 1 || !Array.isArray(allocations) || !allocations.length) {
    throw new Error('Savdo summasi noto‘g‘ri.');
  }
  if (!String(customerId || '').trim()) throw new Error('Qarz uchun mijozni tanlang.');
  const tenders = [];
  const seen = new Set();
  let debt = 0;
  let allocated = 0;
  for (const row of allocations) {
    if (!row || !Number.isSafeInteger(row.amount) || row.amount < 1 ||
        seen.has(row.method) || (row.method !== QARZ_METHOD && !allowedTenderMethods.has(row.method))) {
      throw new Error('To‘lov usuli yoki summa noto‘g‘ri.');
    }
    seen.add(row.method);
    allocated += row.amount;
    if (!Number.isSafeInteger(allocated) || allocated > total) {
      throw new Error('To‘lov va qarz yig‘indisi chek summasiga teng bo‘lishi kerak.');
    }
    if (row.method === QARZ_METHOD) debt = row.amount;
    else tenders.push({ ...row });
  }
  if (allocated !== total || debt < 1) {
    throw new Error('To‘lov va qarz yig‘indisi chek summasiga teng bo‘lishi kerak.');
  }
  return { tenders, debt, received: total - debt };
}
