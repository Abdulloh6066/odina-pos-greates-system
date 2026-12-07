export const BACKUP_ENTITIES = Object.freeze([
  'Shop', 'Settings', 'Category', 'Product', 'Ingredient', 'ProductStock',
  'IngredientStock', 'Recipe', 'RecipeItem', 'ProductionBatch',
  'ProductionBatchItem', 'StockTransfer', 'ShopRequest', 'ShopRequestItem',
  'SupplierReceipt', 'SupplierReceiptItem', 'SupplierPayment', 'WasteRecord',
  'StockCount', 'StockCountItem', 'StockMovement', 'Shift',
  'ShiftProductSnapshot', 'Sale', 'SaleItem', 'Payment', 'Refund',
  'CashMovement', 'CashRecipient', 'BudgetBalance', 'BudgetTransaction',
  'Customer', 'CustomerOrder', 'CustomerOrderItem', 'OrderPayment',
  'DailyShopReport', 'ActionHistory', 'WholesaleSale', 'SupplierOpeningDebt',
  'BudgetExpenseCategory', 'IngredientRequisition', 'BirthdayFollowup',
  'RecipientCreationRequest', 'CheckoutTiming', 'DailyExportConfig',
  'production-batch', 'production-batch-item', 'recipe', 'recipe-item', 'shift-product-snapshot',
  'User', 'DiscountCode',
]);

// Only business details of staff and discounts belong in a portable archive.
const projections = {
  User: ['id', 'display_name', 'full_name', 'role', 'shop_id', 'shop_name', 'active'],
  DiscountCode: ['id', 'percentage', 'active', 'usage_count', 'single_use', 'valid_until', 'used_at', 'used_by_sale_id'],
};
const secretField = /(?:^|_)(?:password|passcode|pin|secret|token|salt|api_key|access_key)(?:_|$)/i;
const PAGE_SIZE = 500;

async function readPage(entity, query, fields, signal) {
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    try {
      return await entity.filter(query, 'id', PAGE_SIZE, 0, fields);
    } catch (error) {
      const status = Number(error?.status ?? error?.response?.status);
      if (attempt >= 4 || ![429, 502, 503, 504].includes(status)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 2000 * 2 ** attempt));
    }
  }
}

export async function collectBusinessBackup(entities, { onProgress = () => {}, signal, generatedAt = new Date().toISOString() } = {}) {
  const counts = {};
  const header = {
    format: 'odina-business-archive', version: 2, generated_at: generatedAt,
    notice: 'Barcha filiallar. Eksport boshlanganidan keyin yaratilgan yozuvlar keyingi nusxaga kiradi. Mavjud yozuvlar o‘qish vaqtida o‘zgarishi mumkin. Rasmlar havola sifatida saqlanadi. Kirish ma’lumotlari, chegirma kodlari va Telegram xizmat yozuvlari kiritilmaydi.',
  };
  // Build a Blob per page so a large POS archive never becomes one giant JS string.
  const parts = [JSON.stringify(header).slice(0, -1), ',"records":{'];
  let total = 0;
  for (const [index, name] of BACKUP_ENTITIES.entries()) {
    const fields = projections[name];
    parts.push((index ? ',' : '') + JSON.stringify(name) + ':[');
    let lastId = '';
    let count = 0;
    onProgress({ name, index, total });
    try {
      for (;;) {
        const query = { created_date: { $lte: generatedAt } };
        if (lastId) query.id = { $gt: lastId };
        const page = await readPage(entities[name], query, fields, signal);
        signal?.throwIfAborted();
        if (!Array.isArray(page)) throw new Error('Eksport javobi noto‘g‘ri.');
        if (!page.length) break;
        const rows = page.map((row) => {
          if (typeof row?.id !== 'string' || row.id <= lastId) throw new Error('ID yo‘q, takrorlandi yoki tartib buzildi.');
          lastId = row.id;
          return fields ? Object.fromEntries(fields.filter((key) => Object.hasOwn(row, key)).map((key) => [key, row[key]])) : row;
        });
        const json = JSON.stringify(rows, (key, value) => secretField.test(key) ? undefined : value);
        parts.push(new Blob([count ? ',' : '', json.slice(1, -1)]));
        count += rows.length;
        total += rows.length;
        onProgress({ name, index, total });
      }
    } catch (error) {
      throw new Error(name + ' — ' + (error?.message || 'O‘qib bo‘lmadi.'));
    }
    parts.push(']');
    counts[name] = count;
  }
  parts.push('},"counts":', JSON.stringify(counts), ',"completed_at":', JSON.stringify(new Date().toISOString()), '}');
  return { generated_at: generatedAt, counts, total, blob: new Blob(parts, { type: 'application/json;charset=utf-8' }) };
}

export function downloadBusinessBackup(backup) {
  const stamp = backup.generated_at.replace(/[:.]/g, '-');
  const name = `odina-biznes-zaxira-${stamp}.json`;
  const url = URL.createObjectURL(backup.blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return name;
}
