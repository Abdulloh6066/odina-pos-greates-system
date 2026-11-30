import '@/styles/operations-workbench.css';
import React, { useEffect, useState, useMemo, useRef } from "react";
import { useOutletContext } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import {
  Banknote,
  CheckCircle2,
  ChevronRight,
  Clock,
  Package,
  PackageCheck,
  PlayCircle,
  ReceiptText,
  RotateCcw,
  Search,
  WalletCards,
} from "lucide-react";
import { formatUZS, formatNum, saleOccurredAt } from "@/lib/pos";
import { formatUzbekistan, formatUzbekistanDateTime } from "@/lib/uzbekistan-time";
import PageHeader from "@/components/PageHeader";
import ShiftStockPrintDialog from "@/components/pos/ShiftStockPrintDialog";
import { stockBalanceLabel } from "@/lib/kassa-stock";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  filterShiftHistory,
  listShiftHistoryShops,
  shiftHistoryStatusGroup,
} from "@/lib/shift-history";
import { readAllEntityPages, shiftsHistoryQuery } from "@/lib/history-pagination";
import { useEntityHistory } from "@/hooks/useEntityHistory";
import { managerShiftHistoryEntity, loadManagerShiftDetail } from "@/lib/manager-shift-history";

const PAYMENT_LABELS = {
  cash: "Naqd pul",
  bank_card: "Bank card",
  online: "Online",
  uzcard: "Uzcard",
  humo: "Humo",
  click: "Click",
  payme: "Payme",
  bank_transfer: "Bank o‘tkazmasi",
  other: "Boshqa onlayn",
};

const EXPENSE_LABELS = {
  shop_expense: "Do‘kon xarajati",
  goods_payment: "Tovarlarga pul",
  owner_withdrawal: "Egasi olgan pul",
  other_expense: "Boshqa chiqim",
};

const EMPTY_DETAIL = {
  sales: [],
  saleItems: [],
  movements: [],
  refunds: [],
  stockSnapshots: [],
  canViewMovements: true,
  partial: false,
};

const dateTime = (value) => value
  ? formatUzbekistanDateTime(value, { month: "short" })
  : "—";

const errorText = (error) => (
  error?.response?.data?.error || error?.data?.error || error?.message || String(error || "Noma’lum xato")
);
const latestFirst = (rows, field) => [...(rows || [])].sort((left, right) =>
  String(right[field] || '').localeCompare(String(left[field] || '')));

export default function Shifts() {
  const { user, adminShopScope } = useOutletContext();
  const shopScope = user?.role === 'admin' && adminShopScope?.isAdmin ? adminShopScope : null;
  const role = user?.role || "cashier";
  const [shopOptions, setShopOptions] = useState([]);
  const detailRequest = useRef(0);
  const [selectedShift, setSelectedShift] = useState(null);
  const [detail, setDetail] = useState(EMPTY_DETAIL);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [filters, setFilters] = useState({
    query: "",
    date: "",
    shop_id: "all",
    status: "all",
  });
  const effectiveFilters = useMemo(() => shopScope ? { ...filters, shop_id: shopScope.shopId } : filters, [filters, shopScope?.shopId]);

  const shiftHistory = useMemo(() => role === 'manager'
    ? managerShiftHistoryEntity(base44, effectiveFilters) : base44.entities.Shift, [role, effectiveFilters]);
  const { rows: shifts, loading, loadingMore, error: loadError, hasMore, reload: load, loadMore } = useEntityHistory(
    shiftHistory, shiftsHistoryQuery({ user, ...effectiveFilters }), "-opened_at",
  );
  useEffect(() => {
    let current = true;
    readAllEntityPages(base44.entities.Shop, {}, 'name', () => current)
      .then((rows) => { if (current) setShopOptions(rows); }).catch(() => {});
    return () => { current = false; detailRequest.current += 1; };
  }, []);

  const visible = useMemo(() => {
    if (role === "cashier") return shifts.filter((shift) => shift.user_id === user?.id);
    return shifts;
  }, [shifts, role, user]);

  const shops = useMemo(() => {
    if (shopScope) return (shopScope.shops || []).map((shop) => ({ id: shop.id, name: shop.name }));
    const permitted = ['cashier', 'manager'].includes(role)
      ? shopOptions.filter((shop) => shop.id === (user?.shop_id || user?.data?.shop_id)) : shopOptions;
    const available = new Map(permitted.map((shop) => [shop.id, { id: shop.id, name: shop.name }]));
    for (const shop of listShiftHistoryShops(visible)) if (!available.has(shop.id)) available.set(shop.id, shop);
    return [...available.values()].sort((a, b) => a.name.localeCompare(b.name, 'uz'));
  }, [visible, shopOptions, role, user, shopScope]);
  const filtered = useMemo(() => shopScope?.ready === false ? [] : filterShiftHistory(visible, effectiveFilters), [visible, effectiveFilters, shopScope]);
  const open = filtered.filter((shift) => shiftHistoryStatusGroup(shift) === "open");
  const closed = filtered.filter((shift) => shiftHistoryStatusGroup(shift) === "closed");
  const hasFilters = Boolean(
    filters.query.trim()
    || filters.date
    || effectiveFilters.shop_id !== "all"
    || filters.status !== "all",
  );

  const changeFilter = (key, value) => {
    if (key === 'shop_id' && shopScope) { shopScope.selectShop(value); return; }
    setFilters((current) => ({ ...current, [key]: value }));
  };

  const clearFilters = () => {
    setFilters({ query: "", date: "", shop_id: "all", status: "all" });
  };

  const openDetails = async (shift) => {
    const request = ++detailRequest.current;
    const isCurrent = () => request === detailRequest.current;
    setSelectedShift(shift);
    setDetail(EMPTY_DETAIL);
    setDetailError("");
    setDetailLoading(true);

    if (role === 'manager') {
      try {
        const result = await loadManagerShiftDetail(base44, shift.id);
        if (isCurrent()) { setSelectedShift(result.shift); setDetail(result.detail); }
      } catch (error) {
        if (isCurrent()) setDetailError(errorText(error));
      } finally {
        if (isCurrent()) setDetailLoading(false);
      }
      return;
    }

    const canViewMovements = role === "admin" || role === "manager" || role === "cashier";
    const requests = [
      readAllEntityPages(base44.entities.Sale, { shift_id: shift.id }, "id", isCurrent),
      readAllEntityPages(base44.entities.SaleItem, { shift_id: shift.id }, "id", isCurrent),
      canViewMovements
        ? readAllEntityPages(base44.entities.CashMovement, { shift_id: shift.id }, "id", isCurrent)
        : Promise.resolve([]),
      readAllEntityPages(base44.entities.Refund, { shift_id: shift.id }, "id", isCurrent),
      readAllEntityPages(base44.entities.ShiftProductSnapshot, { shift_id: shift.id }, "id", isCurrent),
    ];

    try {
      const results = await Promise.allSettled(requests);
      if (!isCurrent()) return;
      if (results[0].status === "rejected") throw results[0].reason;

      setDetail({
        sales: latestFirst(results[0].value, 'created_date'),
        saleItems: results[1].status === "fulfilled" ? latestFirst(results[1].value, 'created_at') : [],
        movements: results[2].status === "fulfilled" ? latestFirst(results[2].value, 'created_at') : [],
        refunds: results[3].status === "fulfilled" ? latestFirst(results[3].value, 'created_at') : [],
        stockSnapshots: results[4].status === "fulfilled" ? [...(results[4].value || [])].sort((left, right) =>
          String(left.product_name_snapshot || '').localeCompare(String(right.product_name_snapshot || ''), 'uz')) : [],
        canViewMovements,
        partial: results.slice(1).some((result) => result.status === "rejected"),
      });
    } catch (error) {
      if (isCurrent()) setDetailError(errorText(error));
    } finally {
      if (isCurrent()) setDetailLoading(false);
    }
  };

  const closeDetails = () => {
    detailRequest.current += 1;
    setDetailLoading(false);
    setSelectedShift(null);
    setDetail(EMPTY_DETAIL);
    setDetailError("");
  };

  return (
    <div className="odina-page odina-workbench odina-operations odina-shifts p-5 sm:p-8 max-w-6xl mx-auto animate-fade-in">
      <PageHeader
        title="Smenalar"
        eyebrow="SMENA NAZORATI"
        subtitle={role === "cashier"
          ? `Ko‘rsatilgan: ${formatNum(filtered.length)} ta smena · faqat sizniki`
          : `Ko‘rsatilgan: ${formatNum(filtered.length)} ta smena`}
        icon={Clock}
      />

      <section
        aria-label="Smenalar tarixini qidirish"
        className="odina-operations-toolbar odina-panel rounded-2xl bg-card border border-border p-4 sm:p-5 mb-5"
      >
        <div className="odina-toolbar-heading"><h2>Smena jurnalini saralash</h2><p>Do‘kon, kassir va holat bo‘yicha kerakli smenani toping.</p></div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3">
          <FilterField label="Qidirish" className="sm:col-span-2 xl:col-span-1">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                value={filters.query}
                onChange={(event) => changeFilter("query", event.target.value)}
                placeholder="Kassir yoki do‘kon…"
                aria-label="Kassir yoki do‘kon bo‘yicha qidirish"
                className="h-11 rounded-xl pl-9"
              />
            </div>
          </FilterField>

          <FilterField label="Sana">
            <Input
              type="date"
              value={filters.date}
              onChange={(event) => changeFilter("date", event.target.value)}
              aria-label="Smena sanasi"
              className="h-11 rounded-xl"
            />
          </FilterField>

          <FilterField label="Do‘kon">
            <Select value={effectiveFilters.shop_id} onValueChange={(value) => changeFilter("shop_id", value)}>
              <SelectTrigger className="h-11 rounded-xl bg-card">
                <SelectValue placeholder="Barcha do‘konlar" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Barcha do‘konlar</SelectItem>
                {shops.map((shop) => (
                  <SelectItem key={shop.id} value={shop.id}>{shop.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FilterField>

          <FilterField label="Holati">
            <Select value={filters.status} onValueChange={(value) => changeFilter("status", value)}>
              <SelectTrigger className="h-11 rounded-xl bg-card">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Barcha smenalar</SelectItem>
                <SelectItem value="open">Ochiq / yopilmoqda</SelectItem>
                <SelectItem value="closed">Yopilgan</SelectItem>
              </SelectContent>
            </Select>
          </FilterField>

          <div className="flex items-end">
            <Button
              type="button"
              variant="outline"
              onClick={clearFilters}
              disabled={!hasFilters}
              className="w-full min-h-11 rounded-xl"
            >
              <RotateCcw className="w-4 h-4" />
              Tozalash
            </Button>
          </div>
        </div>
        {hasFilters && (
          <p className="text-xs text-muted-foreground mt-3">
            {formatNum(filtered.length)} ta natija ko‘rsatilgan{hasMore ? '. Yana natijalar bor.' : '.'}
          </p>
        )}
      </section>

      <div className="odina-operations-metrics grid grid-cols-3 mb-6">
        <div className="odina-operations-metric"><p className="text-xs text-muted-foreground">Ko‘rsatilgan smenalar</p><p className="odina-metric-value">{formatNum(filtered.length)}{hasMore ? '+' : ''}</p></div>
        <div className="odina-operations-metric"><p className="text-xs text-muted-foreground">Ko‘rsatilgan ochiq smenalar</p><p className="odina-metric-value">{formatNum(open.length)}</p></div>
        <div className="odina-operations-metric"><p className="text-xs text-muted-foreground">Ko‘rsatilgan yopilgan smenalar</p><p className="odina-metric-value">{formatNum(closed.length)}</p></div>
      </div>
      {loadError && <div role="alert" className="rounded-xl border border-destructive/30 p-3 text-sm text-destructive mb-4">
        {loadError} <Button variant="outline" onClick={load} disabled={loading}>Qayta urinish</Button>
      </div>}
      {loading ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="h-44 rounded-2xl bg-secondary animate-pulse" />
          ))}
        </div>
      ) : !loadError && filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border py-16 px-4 text-center">
          <Search className="w-9 h-9 mx-auto text-muted-foreground/60 mb-3" />
          <p className="font-medium">{hasFilters ? "Qidiruv bo‘yicha smena topilmadi." : "Hali smena tarixi yo‘q."}</p>
          {hasFilters && (
            <Button type="button" variant="ghost" onClick={clearFilters} className="mt-2 min-h-11 rounded-xl">
              Filtrlarni tozalash
            </Button>
          )}
        </div>
      ) : (
        <>
          {open.length > 0 && (
            <div className="mb-6">
              <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-3 flex items-center gap-1.5">
                <PlayCircle className="w-4 h-4 text-emerald-600" /> Hozir ochiq
              </h2>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {open.map((shift) => (
                  <ShiftCard key={shift.id} shift={shift} onOpen={() => openDetails(shift)} />
                ))}
              </div>
            </div>
          )}

          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide mb-3 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" /> Yopilgan
          </h2>
          {closed.length === 0 ? (
            <p className="text-sm text-muted-foreground py-10 text-center">
              {hasFilters ? "Filtrga mos yopilgan smena yo‘q." : "Hali yopilgan smena yo‘q."}
            </p>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {closed.map((shift) => (
                <ShiftCard key={shift.id} shift={shift} onOpen={() => openDetails(shift)} />
              ))}
            </div>
          )}
        </>
      )}
      {!loading && hasMore && <div className="text-center mt-4">
        <Button variant="outline" className="min-h-11 rounded-xl" disabled={loadingMore} onClick={loadMore}>
          {loadingMore ? 'Yuklanmoqda…' : 'Yana smenalarni ko‘rsatish'}
        </Button>
        <p className="text-xs text-muted-foreground mt-2">Qidiruv butun tarix bo‘yicha ishlaydi.</p>
      </div>}

      <ShiftDetailDialog
        shift={selectedShift}
        detail={detail}
        loading={detailLoading}
        error={detailError}
        onClose={closeDetails}
      />
    </div>
  );
}

function ShiftCard({ shift, onOpen }) {
  const opened = shift.opened_at || shift.created_date;
  const diff = Number(shift.difference || 0);
  const plastic = Number(shift.uzcard_sales || 0) + Number(shift.humo_sales || 0);

  return (
    <button
      type="button"
      onClick={onOpen}
      className="odina-shift-card odina-panel w-full text-left rounded-2xl bg-card border border-border p-4 sm:p-5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <div className="flex items-start justify-between gap-2 mb-3">
        <div className="min-w-0">
          <div className="font-semibold truncate">{shift.shop_name}</div>
          <div className="text-xs text-muted-foreground">{shift.user_name}</div>
        </div>
        <span className={"text-[11px] px-2 py-0.5 rounded-full font-medium " + (
          shift.status === "closed"
            ? "bg-secondary text-muted-foreground"
            : shift.status === "closing"
              ? "bg-amber-50 text-amber-800"
              : "bg-emerald-50 text-emerald-700"
        )}>
          {shift.status === "closed" ? "Yopilgan" : shift.status === "closing" ? "Yopilmoqda" : "Ochiq"}
        </span>
      </div>

      <div className="text-xs text-muted-foreground mb-3">
        {formatUzbekistan(opened, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}
        {shift.closed_at ? " → " + formatUzbekistan(shift.closed_at, {
          day: "2-digit",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
        }) : ""}
      </div>

      <div className="grid grid-cols-2 gap-2 text-xs">
        <Cell label="Jami" value={formatUZS(shift.total_sales)} bold />
        <Cell label="Buyurtmalar" value={formatNum(shift.order_count)} />
        <Cell label="Naqd pul" value={formatUZS(shift.cash_sales)} />
        <Cell label="Bank card" value={formatUZS(plastic)} />
        <Cell label="Online" value={formatUZS(shift.online_sales)} />
      </div>

      {shift.status === "closed" && (
        <div className={"mt-3 text-sm font-medium px-3 py-2 rounded-xl " + (
          diff === 0
            ? "bg-emerald-50 text-emerald-700"
            : diff > 0
              ? "bg-primary/10 text-brand-ink"
              : "bg-red-50 text-destructive"
        )}>
          Naqd pul farqi: {diff > 0 ? "+" : ""}{formatUZS(diff)}
        </div>
      )}

      <div className="mt-3 pt-3 border-t border-border flex items-center justify-end gap-1 text-xs font-medium text-brand-ink">
        Batafsil ko‘rish <ChevronRight className="w-4 h-4" />
      </div>
    </button>
  );
}

function ShiftDetailDialog({ shift, detail, loading, error, onClose }) {
  const saleItemsBySale = useMemo(() => {
    const grouped = new Map();
    for (const item of detail.saleItems || []) {
      const list = grouped.get(item.sale_id) || [];
      list.push(item);
      grouped.set(item.sale_id, list);
    }
    return grouped;
  }, [detail.saleItems]);

  const products = useMemo(() => {
    const grouped = new Map();

    for (const sale of detail.sales || []) {
      const recorded = saleItemsBySale.get(sale.id);
      const items = recorded?.length ? recorded : sale.items || [];

      for (const item of items) {
        const productId = item.product_id || "";
        const name = item.product_name_snapshot || item.product_name || "Noma’lum mahsulot";
        const key = productId || name;
        const quantity = Number(item.quantity || 0);
        const amount = Number(
          item.line_total ?? item.subtotal ?? Number(item.unit_price || item.price || 0) * quantity,
        );
        const current = grouped.get(key) || { key, name, quantity: 0, amount: 0 };
        current.quantity += quantity;
        current.amount += amount;
        grouped.set(key, current);
      }
    }

    return Array.from(grouped.values()).sort((a, b) => b.amount - a.amount || b.quantity - a.quantity || a.name.localeCompare(b.name, 'uz'));
  }, [detail.sales, saleItemsBySale]);

  if (!shift) return null;

  const plastic = Number(shift.uzcard_sales || 0) + Number(shift.humo_sales || 0);
  const online = Number(shift.online_sales || 0);
  const movementsTotal = (detail.movements || []).reduce(
    (sum, movement) => sum + Number(movement.amount || 0),
    0,
  );
  const refundsTotal = (detail.refunds || []).reduce(
    (sum, refund) => sum + Number(refund.amount || 0),
    0,
  );
  const diff = Number(shift.difference || 0);

  return (
    <Dialog open={!!shift} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="sm:max-w-3xl max-h-[92dvh] overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="font-display text-xl">Smena tafsilotlari</DialogTitle>
        </DialogHeader>

        <div className="text-xs text-muted-foreground -mt-1">
          {shift.shop_name} · Kassir: {shift.user_name}
          <br />
          {dateTime(shift.opened_at || shift.created_date)}
          {shift.closed_at ? " → " + dateTime(shift.closed_at) : ""}
        </div>

        {loading ? (
          <div className="space-y-3 py-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {Array.from({ length: 6 }).map((_, index) => (
                <div key={index} className="h-20 rounded-xl bg-secondary animate-pulse" />
              ))}
            </div>
            <div className="h-44 rounded-2xl bg-secondary animate-pulse" />
            <div className="h-44 rounded-2xl bg-secondary animate-pulse" />
          </div>
        ) : error ? (
          <div className="rounded-xl bg-red-50 text-destructive p-4 text-sm">
            Smena ma’lumotlarini yuklab bo‘lmadi: {error}
          </div>
        ) : (
          <div className="space-y-5">
            {detail.partial && (
              <div className="rounded-xl bg-amber-50 text-amber-800 p-3 text-xs">
                Ayrim eski qo‘shimcha yozuvlar yuklanmadi. Asosiy smena va savdo ma’lumotlari ko‘rsatilmoqda.
              </div>
            )}

            <section>
              <SectionTitle icon={WalletCards} title="Smena hisoboti" />
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <SummaryCard label="Jami savdo" value={formatUZS(shift.total_sales)} />
                <SummaryCard label="Naqd savdo" value={formatUZS(shift.cash_sales)} />
                <SummaryCard label="Bank card" value={formatUZS(plastic)} />
                <SummaryCard label="Online" value={formatUZS(online)} />
                {Number(shift.bank_transfer_sales || 0) !== 0 && <SummaryCard label="Eski bank o‘tkazmalari" value={formatUZS(shift.bank_transfer_sales)} />}
                <SummaryCard label="Kassadan berildi" value={formatUZS(shift.cash_removed || movementsTotal)} warn />
                <SummaryCard label="Qaytarishlar" value={formatUZS(shift.refunds_total || refundsTotal)} danger />
              </div>

              <div className="mt-3 rounded-2xl border border-border overflow-hidden">
                <CashRow label="Boshlang‘ich naqd pul" value={formatUZS(shift.starting_cash)} />
                <CashRow label="Kutilgan naqd pul" value={formatUZS(shift.expected_cash)} />
                {shift.status === "closed" && (
                  <>
                    <CashRow label="Sanalgan naqd pul" value={formatUZS(shift.actual_cash)} />
                    {shift.budget_settled && (
                      <>
                        <CashRow label="Budgetga topshirilgan naqd" value={formatUZS(shift.budget_cash_submitted)} />
                        <CashRow label="Keyingi smenaga qoldirilgan" value={formatUZS(shift.cash_left_for_next_shift)} />
                      </>
                    )}
                    <CashRow
                      label="Farq"
                      value={(diff > 0 ? "+" : "") + formatUZS(diff)}
                      valueClass={diff === 0 ? "text-emerald-700" : diff > 0 ? "text-brand-ink" : "text-destructive"}
                      bold
                    />
                  </>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3 text-xs">
                <Cell label="Bank card" value={formatUZS(plastic)} />
                <Cell label="Online" value={formatUZS(shift.online_sales)} />
                {Number(shift.bank_transfer_sales || 0) !== 0 && <Cell label="Eski bank o‘tkazmalari" value={formatUZS(shift.bank_transfer_sales)} />}
              </div>
            </section>

            {shift.status === "closed" && (
              <StockSnapshotSection
                key={shift.id}
                shift={shift}
                snapshots={detail.stockSnapshots}
                recorded={shift.stock_count_completed === true}
              />
            )}

            <section>
              <SectionTitle
                icon={Package}
                title={"Sotilgan mahsulotlar · " + formatNum(products.reduce((sum, item) => sum + item.quantity, 0)) + " dona"}
              />
              {products.length === 0 ? (
                <EmptyText text="Bu smenada mahsulot savdosi topilmadi." />
              ) : (
                <div className="rounded-2xl border border-border divide-y divide-border overflow-hidden">
                  {products.map((product) => (
                    <div key={product.key} className="flex items-center justify-between gap-3 px-3.5 py-3 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium truncate">{product.name}</p>
                        <p className="text-xs text-muted-foreground">{formatNum(product.quantity)} dona</p>
                      </div>
                      <p className="font-semibold whitespace-nowrap">{formatUZS(product.amount)}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section>
              <SectionTitle
                icon={ReceiptText}
                title={"Barcha savdolar · " + formatNum(detail.sales.length)}
              />
              {detail.sales.length === 0 ? (
                <EmptyText text="Bu smenada savdo topilmadi." />
              ) : (
                <div className="space-y-3">
                  {detail.sales.map((sale) => {
                    const recordedItems = saleItemsBySale.get(sale.id);
                    const items = recordedItems?.length ? recordedItems : sale.items || [];

                    return (
                      <div key={sale.id} className="rounded-2xl border border-border p-3.5">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="font-semibold">{sale.sale_number || "Savdo"}</p>
                            <p className="text-xs text-muted-foreground mt-0.5">{dateTime(saleOccurredAt(sale))}</p>
                          </div>
                          <div className="text-right">
                            <p className={"font-semibold " + (sale.status === "refunded" ? "line-through text-muted-foreground" : "")}>
                              {formatUZS(sale.total)}
                            </p>
                            {sale.status === "refunded" && (
                              <span className="text-[11px] text-destructive">Qaytarilgan</span>
                            )}
                          </div>
                        </div>

                        <div className="mt-3 pt-3 border-t border-dashed border-border space-y-1.5">
                          {items.map((item, index) => {
                            const name = item.product_name_snapshot || item.product_name || "Mahsulot";
                            const quantity = Number(item.quantity || 0);
                            const amount = Number(
                              item.line_total ?? item.subtotal ?? Number(item.unit_price || item.price || 0) * quantity,
                            );
                            return (
                              <div key={item.id || index} className="flex justify-between gap-3 text-sm">
                                <span className="min-w-0">{formatNum(quantity)}{item.sale_unit === 'gram' ? ' g' : '×'} {name}</span>
                                <span className="font-medium whitespace-nowrap">{formatUZS(amount)}</span>
                              </div>
                            );
                          })}
                        </div>

                        {Number(sale.discount_amount || 0) > 0 && (
                          <div className="flex justify-between text-xs text-brand-ink mt-2">
                            <span>Chegirma{sale.discount_code ? " · " + sale.discount_code : ""}</span>
                            <span>−{formatUZS(sale.discount_amount)}</span>
                          </div>
                        )}

                        <div className="flex flex-wrap gap-1.5 mt-3">
                          {(sale.payments || []).map((payment, index) => (
                            <span key={index} className="rounded-full bg-secondary px-2.5 py-1 text-[11px] font-medium">
                              {PAYMENT_LABELS[payment.method] || payment.method}: {formatUZS(payment.amount)}
                            </span>
                          ))}
                          {(!sale.payments || sale.payments.length === 0) && sale.payment_methods_summary && (
                            <span className="rounded-full bg-secondary px-2.5 py-1 text-[11px] font-medium">
                              {sale.payment_methods_summary}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section>
              <SectionTitle
                icon={Banknote}
                title={"Kassadan berilgan pullar · " + formatUZS(movementsTotal)}
              />
              {!detail.canViewMovements ? (
                <EmptyText text="Bu ma’lumotni ko‘rish huquqi sizning rolingizga berilmagan." />
              ) : detail.movements.length === 0 ? (
                <EmptyText text="Bu smenada kassadan pul berilmagan." />
              ) : (
                <div className="space-y-2.5">
                  {detail.movements.map((movement) => (
                    <div key={movement.id} className="rounded-2xl border border-border p-3.5 flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <p className="font-medium break-words">{movement.reason || "Kassadan pul berildi"}</p>
                        <p className="text-xs text-muted-foreground mt-1">
                          {EXPENSE_LABELS[movement.expense_category] || "Boshqa chiqim"}
                          {movement.recipient_name_snapshot ? " · Kimga: " + movement.recipient_name_snapshot : ""}
                        </p>
                        <p className="text-xs text-muted-foreground mt-1">
                          {dateTime(movement.created_at || movement.created_date)}
                          {movement.employee_name ? " · " + movement.employee_name : ""}
                        </p>
                      </div>
                      <p className="font-semibold text-amber-700 whitespace-nowrap">−{formatUZS(movement.amount)}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {(detail.refunds.length > 0 || Number(shift.refunds_total || 0) > 0) && (
              <section>
                <SectionTitle icon={RotateCcw} title={"Qaytarishlar · " + formatUZS(refundsTotal || shift.refunds_total)} />
                {detail.refunds.length === 0 ? (
                  <EmptyText text="Qaytarish summasi smenada saqlangan, lekin eski batafsil yozuv topilmadi." />
                ) : (
                  <div className="space-y-2.5">
                    {detail.refunds.map((refund) => (
                      <div key={refund.id} className="rounded-2xl border border-red-100 bg-red-50/60 p-3.5">
                        <div className="flex justify-between gap-3">
                          <div>
                            <p className="font-medium">{refund.sale_number || refund.refund_number || "Qaytarish"}</p>
                            <p className="text-xs text-muted-foreground mt-1">{refund.reason || "Sabab ko‘rsatilmagan"}</p>
                            <p className="text-xs text-muted-foreground mt-1">{dateTime(refund.created_at || refund.created_date)}</p>
                          </div>
                          <p className="font-semibold text-destructive whitespace-nowrap">−{formatUZS(refund.amount)}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>
        )}

        <Button type="button" variant="outline" onClick={onClose} className="w-full min-h-11 rounded-xl">
          Yopish
        </Button>
      </DialogContent>
    </Dialog>
  );
}

function StockSnapshotSection({ shift, snapshots, recorded }) {
  const [printOpen, setPrintOpen] = useState(false);
  const rows = snapshots || [];
  const total = field => {
    const quantities = new Map();
    for (const row of rows) {
      const unit = row.unit || 'piece';
      quantities.set(unit, (quantities.get(unit) || 0) + Number(row[field] || 0));
    }
    return [...quantities].map(([unit, quantity]) => stockBalanceLabel({ unit, quantity })).join(' + ');
  };

  return (
    <section>
      <SectionTitle icon={PackageCheck} title={"Yopilishdagi tizim qoldig‘i · " + formatNum(rows.length) + " tur"} />
      {rows.length > 0 && <Button type="button" variant="outline" className="mb-3 min-h-11" onClick={() => setPrintOpen(true)}>
        Qoldiqni chop etish
      </Button>}
      {printOpen && <ShiftStockPrintDialog shift={shift} rows={rows} reprint onClose={() => setPrintOpen(false)} />}

      {rows.length === 0 ? (
        <EmptyText
          text={recorded
            ? "Bu smena yopilganda do‘konda mahsulot qoldig‘i bo‘lmagan."
            : "Bu eski smena uchun yopilishdagi qoldiq saqlanmagan."}
        />
      ) : (
        <div className="space-y-3">
          <p className="rounded-xl bg-secondary/60 px-3 py-2.5 text-xs text-muted-foreground">
            Bu miqdorlar kassir tomonidan sanalmagan — tizim smena yopilgan paytda ularni avtomatik saqlagan.
          </p>
          <div className="grid grid-cols-3 gap-2 text-xs">
            <Cell label="Smena boshida" value={total('opening_quantity')} bold />
            <Cell label="Transfer keldi" value={total('received_quantity')} bold />
            <Cell label="Yopilganda qoldi" value={total('expected_quantity')} bold />
          </div>

          <div className="hidden sm:block rounded-2xl border border-border overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-secondary/70 text-xs text-muted-foreground">
                <tr>
                  <th className="text-left font-medium px-3 py-2.5">Mahsulot</th>
                  <th className="text-right font-medium px-2 py-2.5">Boshida</th>
                  <th className="text-right font-medium px-2 py-2.5">Keldi</th>
                  <th className="text-right font-medium px-2 py-2.5">Sotildi</th>
                  <th className="text-right font-medium px-2 py-2.5">Chiqit</th>
                  <th className="text-right font-medium px-3 py-2.5">Qoldi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((row) => (
                  <tr key={row.id || row.product_id}>
                    <td className="px-3 py-3">
                      <p className="font-medium">{row.product_name_snapshot}</p>
                      {(Number(row.returned_quantity || 0) !== 0 || Number(row.other_change_quantity || 0) !== 0) && (
                        <p className="text-[11px] text-muted-foreground mt-0.5">
                          Qaytdi +{formatNum(row.returned_quantity)} · Boshqa {signedQuantity(row.other_change_quantity)}
                        </p>
                      )}
                    </td>
                    <td className="text-right px-2 py-3">{formatNum(row.opening_quantity)}</td>
                    <td className="text-right px-2 py-3 text-emerald-700">+{formatNum(row.received_quantity)}</td>
                    <td className="text-right px-2 py-3">{formatNum(row.sold_quantity)}</td>
                    <td className="text-right px-2 py-3 text-amber-700">{formatNum(row.waste_quantity)}</td>
                    <td className="text-right px-3 py-3 font-bold">{stockBalanceLabel({ quantity: row.expected_quantity, unit: row.unit || 'piece' })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="sm:hidden space-y-2.5">
            {rows.map((row) => (
              <div key={row.id || row.product_id} className="rounded-2xl border border-border p-3.5">
                <div className="flex justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold truncate">{row.product_name_snapshot}</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      Boshida {formatNum(row.opening_quantity)} · Keldi +{formatNum(row.received_quantity)}
                      <br />
                      Sotildi {formatNum(row.sold_quantity)} · Chiqit {formatNum(row.waste_quantity)}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs text-muted-foreground">Yopilganda qoldi</p>
                    <p className="font-bold">{stockBalanceLabel({ quantity: row.expected_quantity, unit: row.unit || 'piece' })}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

const signedQuantity = (value) => {
  const number = Number(value || 0);
  return (number > 0 ? "+" : "") + formatNum(number);
};

function SectionTitle({ icon: Icon, title }) {
  return (
    <h3 className="font-semibold mb-2.5 flex items-center gap-2">
      <span className="w-8 h-8 rounded-lg bg-primary/10 text-brand-ink flex items-center justify-center">
        <Icon className="w-4 h-4" />
      </span>
      {title}
    </h3>
  );
}

function SummaryCard({ label, value, warn, danger }) {
  const color = danger
    ? "bg-red-50 text-destructive"
    : warn
      ? "bg-amber-50 text-amber-800"
      : "bg-secondary/60";

  return (
    <div className={"rounded-xl p-3 " + color}>
      <p className="text-[11px] opacity-75">{label}</p>
      <p className="font-semibold mt-1">{value}</p>
    </div>
  );
}

function CashRow({ label, value, valueClass = "", bold }) {
  return (
    <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm border-b border-border last:border-b-0">
      <span className="text-muted-foreground">{label}</span>
      <span className={(bold ? "font-bold " : "font-medium ") + valueClass}>{value}</span>
    </div>
  );
}

function EmptyText({ text }) {
  return (
    <div className="rounded-2xl border border-dashed border-border py-8 px-4 text-center text-sm text-muted-foreground">
      {text}
    </div>
  );
}

function FilterField({ label, className = "", children }) {
  return (
    <label className={"block " + className}>
      <span className="text-xs font-medium text-muted-foreground mb-1.5 block">{label}</span>
      {children}
    </label>
  );
}

function Cell({ label, value, bold }) {
  return (
    <div className="flex items-center justify-between bg-secondary/50 rounded-lg px-2.5 py-1.5">
      <span className="text-muted-foreground">{label}</span>
      <span className={bold ? "font-semibold" : "font-medium"}>{value}</span>
    </div>
  );
}
