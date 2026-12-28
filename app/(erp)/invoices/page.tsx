"use client";

import { useCallback, useEffect, useState } from "react";
import Decimal from "decimal.js";
import { Edit3, Eye, FileText, Plus, Printer, Trash2, X } from "lucide-react";
import { useSessionUser } from "@/src/components/AuthProvider";
import { BarcodeSearchInput, type SearchableItem } from "@/src/components/BarcodeSearchInput";
import { ExportButtons } from "@/src/components/ExportButtons";
import { ProtectedDeleteModal } from "@/src/components/ProtectedDeleteModal";
import { useToast } from "@/src/components/Toast";
import { exportToExcel, printArabicDocument } from "@/src/lib/export";
import {
  formatDate,
  formatMoney,
  formatQty,
  INVOICE_STATUS_LABELS,
  INVOICE_TYPE_LABELS,
  PAYMENT_TERMS_LABELS,
  startOfMonthISO,
  todayISO,
} from "@/src/lib/format";
import { apiFetch, saveOfflineDraft } from "@/src/lib/offline-store";

type Party = { id: string; code: string; name: string; type: string };
type Warehouse = { id: string; name: string; branchId: string };
type Channel = { id: string; name: string };
type TaxRate = { id: string; name: string; rate: string };
type InvoiceListItem = {
  id: string;
  invoiceNumber: string;
  type: "SALES" | "PURCHASE" | "SALES_RETURN" | "PURCHASE_RETURN";
  status: string;
  paymentTerms: string;
  invoiceDate: string;
  total: string;
  paidAmount: string;
  remainingAmount: string;
  party: { id: string; name: string };
  warehouse?: { id: string; name: string } | null;
  journalEntry?: { entryNumber: string } | null;
};

type InvoiceDetail = InvoiceListItem & {
  branchId: string;
  warehouseId: string | null;
  partyId: string;
  notes: string | null;
  subtotal: string;
  discountTotal: string;
  taxTotal: string;
  lines: Array<{
    itemId: string;
    unitId: string;
    quantity: string;
    unitPrice: string;
    discountRate: string;
    taxRateId: string | null;
    taxRate: string;
    lineTotal: string;
    item: { code: string; name: string };
    unit: { name: string; symbol: string };
  }>;
};

type DraftLine = {
  itemId: string;
  itemName: string;
  unitId: string;
  unitOptions: Array<{ unitId: string; label: string }>;
  quantity: string;
  unitPrice: string;
  discountRate: string;
  taxRateId: string;
  taxRate: string;
};

export default function InvoicesPage() {
  const { user } = useSessionUser();
  const { toast } = useToast();
  const [tab, setTab] = useState<"archive" | "editor">("archive");
  const [invoices, setInvoices] = useState<InvoiceListItem[]>([]);
  const [items, setItems] = useState<SearchableItem[]>([]);
  const [parties, setParties] = useState<Party[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [taxRates, setTaxRates] = useState<TaxRate[]>([]);

  // Filters
  const [filters, setFilters] = useState({
    fromDate: startOfMonthISO(),
    toDate: todayISO(),
    invoiceNumber: "",
    partyId: "",
    warehouseId: "",
    type: "",
    status: "",
  });

  // View / Delete / Edit state
  const [viewing, setViewing] = useState<InvoiceDetail | null>(null);
  const [deleting, setDeleting] = useState<InvoiceListItem | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editReason, setEditReason] = useState("");

  // Form state
  const [form, setForm] = useState({
    type: "SALES" as InvoiceListItem["type"],
    warehouseId: "",
    partyId: "",
    paymentTerms: "CASH" as "CASH" | "CREDIT" | "PARTIAL",
    paymentChannelId: "",
    paidAmount: "",
    invoiceDate: todayISO(),
    dueDate: "",
    notes: "",
  });
  const [lines, setLines] = useState<DraftLine[]>([]);

  const canEditDelete = user?.role === "ADMIN" || user?.role === "ACCOUNTANT";
  const canCreate = user?.role !== "AUDITOR" && user?.role !== "STOREKEEPER";

  const loadRefs = useCallback(async () => {
    try {
      const [its, ps, whs, chs, trs] = await Promise.all([
        apiFetch<SearchableItem[]>("/api/inventory/items"),
        apiFetch<Party[]>("/api/parties"),
        apiFetch<Warehouse[]>("/api/inventory/warehouses"),
        apiFetch<Channel[]>("/api/payment-channels"),
        apiFetch<TaxRate[]>("/api/settings/tax-rates"),
      ]);
      setItems(its);
      setParties(ps);
      setWarehouses(whs);
      setChannels(chs);
      setTaxRates(trs);
      setForm((f) => ({
        ...f,
        warehouseId: f.warehouseId || whs[0]?.id || "",
        partyId: f.partyId || ps[0]?.id || "",
        paymentChannelId: f.paymentChannelId || chs[0]?.id || "",
      }));
    } catch (err) {
      toast(err instanceof Error ? err.message : "تعذر تحميل القوائم الأساسية", "error");
    }
  }, [toast]);

  const loadArchive = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      Object.entries(filters).forEach(([k, v]) => {
        if (v.trim()) qs.set(k, v.trim());
      });
      setInvoices(await apiFetch<InvoiceListItem[]>(`/api/invoices?${qs.toString()}`));
    } catch (err) {
      toast(err instanceof Error ? err.message : "تعذر تحميل الأرشيف", "error");
    }
  }, [filters, toast]);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  useEffect(() => {
    void loadArchive();
  }, [loadArchive]);

  function addItemLine(item: SearchableItem, matchedUnitId?: string) {
    const unitOptions =
      item.itemUnits && item.itemUnits.length > 0
        ? item.itemUnits.map((u) => ({ unitId: u.unitId, label: u.unit.name }))
        : [{ unitId: item.baseUnit.id, label: item.baseUnit.name }];
    const retailPrice = item.prices?.find((p) => p.priceList.tier === "RETAIL")?.unitPrice ?? "0";
    setLines((prev) => [
      ...prev,
      {
        itemId: item.id,
        itemName: `${item.code} - ${item.name}`,
        unitId: matchedUnitId ?? item.baseUnit.id,
        unitOptions,
        quantity: "1",
        unitPrice: retailPrice,
        discountRate: "0",
        taxRateId: taxRates[0]?.id ?? "",
        taxRate: taxRates[0]?.rate ?? "0",
      },
    ]);
  }

  // Live totals using Decimal.js
  const totals = lines.reduce(
    (acc, l) => {
      const qty = new Decimal(l.quantity || 0);
      const price = new Decimal(l.unitPrice || 0);
      const discRate = new Decimal(l.discountRate || 0);
      const taxRate = new Decimal(l.taxRate || 0);
      const gross = qty.times(price).toDecimalPlaces(4);
      const disc = gross.times(discRate).dividedBy(100).toDecimalPlaces(4);
      const net = gross.minus(disc);
      const tax = net.times(taxRate).dividedBy(100).toDecimalPlaces(4);
      return {
        subtotal: acc.subtotal.plus(gross),
        discount: acc.discount.plus(disc),
        tax: acc.tax.plus(tax),
        total: acc.total.plus(net).plus(tax),
      };
    },
    { subtotal: new Decimal(0), discount: new Decimal(0), tax: new Decimal(0), total: new Decimal(0) },
  );

  async function startEdit(id: string) {
    try {
      const detail = await apiFetch<InvoiceDetail>(`/api/invoices/${id}`);
      setEditingId(id);
      setEditReason("");
      setForm({
        type: detail.type,
        warehouseId: detail.warehouseId ?? warehouses[0]?.id ?? "",
        partyId: detail.partyId,
        paymentTerms: detail.paymentTerms as "CASH" | "CREDIT" | "PARTIAL",
        paymentChannelId: channels[0]?.id ?? "",
        paidAmount: detail.paidAmount,
        invoiceDate: detail.invoiceDate.slice(0, 10),
        dueDate: "",
        notes: detail.notes ?? "",
      });
      setLines(
        detail.lines.map((l) => {
          const found = items.find((i) => i.id === l.itemId);
          return {
            itemId: l.itemId,
            itemName: `${l.item.code} - ${l.item.name}`,
            unitId: l.unitId,
            unitOptions:
              found?.itemUnits?.map((u) => ({ unitId: u.unitId, label: u.unit.name })) ?? [
                { unitId: l.unitId, label: l.unit.name },
              ],
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            discountRate: l.discountRate,
            taxRateId: l.taxRateId ?? "",
            taxRate: l.taxRate,
          };
        }),
      );
      setViewing(null);
      setTab("editor");
    } catch (err) {
      toast(err instanceof Error ? err.message : "تعذر تحميل الفاتورة للتعديل", "error");
    }
  }

  async function submitInvoice(e: React.FormEvent) {
    e.preventDefault();
    if (lines.length === 0) {
      toast("أضف صنفاً واحداً على الأقل", "error");
      return;
    }
    const wh = warehouses.find((w) => w.id === form.warehouseId);
    const payload = {
      branchId: wh?.branchId ?? "",
      warehouseId: form.warehouseId,
      partyId: form.partyId,
      type: form.type,
      paymentTerms: form.paymentTerms,
      paymentChannelId: form.paymentChannelId || null,
      paidAmount: form.paymentTerms === "PARTIAL" ? form.paidAmount || "0" : undefined,
      invoiceDate: form.invoiceDate,
      dueDate: form.dueDate || null,
      notes: form.notes || null,
      lines: lines.map((l) => ({
        itemId: l.itemId,
        unitId: l.unitId,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        discountRate: l.discountRate || "0",
        taxRateId: l.taxRateId || null,
        taxRate: l.taxRate || "0",
      })),
    };

    if (!navigator.onLine) {
      await saveOfflineDraft({
        entity: "invoice",
        label: `فاتورة ${INVOICE_TYPE_LABELS[form.type]} (${lines.length} أصناف)`,
        payload,
      });
      toast("لا يوجد اتصال — تم حفظ الفاتورة كمسودة محلية لحين عودة الإنترنت", "info");
      return;
    }

    try {
      if (editingId) {
        if (editReason.trim().length < 3) {
          toast("يجب إدخال سبب التعديل لإثباته في سجل التدقيق", "error");
          return;
        }
        await apiFetch(`/api/invoices/${editingId}`, {
          method: "PUT",
          body: JSON.stringify({ ...payload, reason: editReason.trim() }),
        });
        toast("تم تعديل الفاتورة وتحديث المخزون والقيود المحاسبية");
      } else {
        await apiFetch("/api/invoices", { method: "POST", body: JSON.stringify(payload) });
        toast("تم إصدار الفاتورة وترحيلها بنجاح");
      }
      setEditingId(null);
      setLines([]);
      setEditReason("");
      setTab("archive");
      await loadArchive();
    } catch (err) {
      toast(err instanceof Error ? err.message : "فشل حفظ الفاتورة", "error");
    }
  }

  function printSingleInvoice(inv: InvoiceDetail) {
    printArabicDocument({
      title: `فاتورة ${INVOICE_TYPE_LABELS[inv.type]} رقم ${inv.invoiceNumber}`,
      subtitle: `العميل/المورد: ${inv.party.name} | التاريخ: ${formatDate(inv.invoiceDate)} | الإجمالي: ${formatMoney(inv.total)} | المدفوع: ${formatMoney(inv.paidAmount)} | المتبقي: ${formatMoney(inv.remainingAmount)}`,
      columns: [
        { key: "item", label: "الصنف" },
        { key: "unit", label: "الوحدة" },
        { key: "qty", label: "الكمية" },
        { key: "price", label: "السعر" },
        { key: "disc", label: "الخصم %" },
        { key: "tax", label: "الضريبة %" },
        { key: "total", label: "الإجمالي" },
      ],
      rows: inv.lines.map((l) => ({
        item: `${l.item.code} - ${l.item.name}`,
        unit: l.unit.symbol,
        qty: formatQty(l.quantity),
        price: formatMoney(l.unitPrice),
        disc: formatQty(l.discountRate, 2),
        tax: formatQty(l.taxRate, 2),
        total: formatMoney(l.lineTotal),
      })),
    });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <FileText className="h-6 w-6 text-blue-600" />
            <span>الفواتير وأرشيف الفواتير السابقة</span>
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            إنشاء ومراجعة وتعديل وإلغاء فواتير المبيعات والمشتريات والمرتجعات مع التصدير إلى Excel و PDF
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => setTab("archive")} className={tab === "archive" ? "erp-btn-primary" : "erp-btn-secondary"}>
            الأرشيف ({invoices.length})
          </button>
          {canCreate && (
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setLines([]);
                setTab("editor");
              }}
              className={tab === "editor" ? "erp-btn-primary" : "erp-btn-secondary"}
            >
              <Plus className="h-4 w-4" />
              <span>فاتورة جديدة</span>
            </button>
          )}
        </div>
      </div>

      {tab === "archive" && (
        <div className="space-y-4">
          <div className="erp-card p-4 space-y-3">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-muted)]">من تاريخ</label>
                <input type="date" className="erp-input num" value={filters.fromDate} onChange={(e) => setFilters({ ...filters, fromDate: e.target.value })} />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-muted)]">إلى تاريخ</label>
                <input type="date" className="erp-input num" value={filters.toDate} onChange={(e) => setFilters({ ...filters, toDate: e.target.value })} />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-muted)]">رقم الفاتورة</label>
                <input className="erp-input num" placeholder="INV-..." value={filters.invoiceNumber} onChange={(e) => setFilters({ ...filters, invoiceNumber: e.target.value })} />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-muted)]">العميل / المورد</label>
                <select className="erp-input" value={filters.partyId} onChange={(e) => setFilters({ ...filters, partyId: e.target.value })}>
                  <option value="">الكل</option>
                  {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-muted)]">المخزن</label>
                <select className="erp-input" value={filters.warehouseId} onChange={(e) => setFilters({ ...filters, warehouseId: e.target.value })}>
                  <option value="">الكل</option>
                  {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-muted)]">الحالة</label>
                <select className="erp-input" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
                  <option value="">الكل</option>
                  <option value="POSTED">مرحّلة</option>
                  <option value="CANCELLED">ملغاة</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end">
              <ExportButtons
                title="أرشيف الفواتير"
                subtitle={`الفترة من ${filters.fromDate || "البداية"} إلى ${filters.toDate || "اليوم"}`}
                fileName="invoices-archive"
                columns={[
                  { key: "invoiceNumber", label: "رقم الفاتورة" },
                  { key: "typeLabel", label: "النوع" },
                  { key: "date", label: "التاريخ" },
                  { key: "party", label: "العميل / المورد" },
                  { key: "warehouse", label: "المخزن" },
                  { key: "total", label: "الإجمالي", numeric: true },
                  { key: "paid", label: "المدفوع", numeric: true },
                  { key: "remaining", label: "المتبقي", numeric: true },
                  { key: "statusLabel", label: "الحالة" },
                ]}
                rows={invoices.map((inv) => ({
                  invoiceNumber: inv.invoiceNumber,
                  typeLabel: INVOICE_TYPE_LABELS[inv.type],
                  date: formatDate(inv.invoiceDate),
                  party: inv.party.name,
                  warehouse: inv.warehouse?.name ?? "—",
                  total: formatMoney(inv.total),
                  paid: formatMoney(inv.paidAmount),
                  remaining: formatMoney(inv.remainingAmount),
                  statusLabel: INVOICE_STATUS_LABELS[inv.status] ?? inv.status,
                }))}
              />
            </div>
          </div>

          <div className="erp-card overflow-x-auto">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>رقم الفاتورة</th>
                  <th>النوع</th>
                  <th>التاريخ</th>
                  <th>الطرف</th>
                  <th>المخزن</th>
                  <th>السداد</th>
                  <th>الإجمالي</th>
                  <th>المتبقي</th>
                  <th>الحالة</th>
                  <th>إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="num font-semibold">{inv.invoiceNumber}</td>
                    <td>{INVOICE_TYPE_LABELS[inv.type]}</td>
                    <td className="num">{formatDate(inv.invoiceDate)}</td>
                    <td>{inv.party.name}</td>
                    <td>{inv.warehouse?.name ?? "—"}</td>
                    <td>{PAYMENT_TERMS_LABELS[inv.paymentTerms] ?? inv.paymentTerms}</td>
                    <td className="num font-bold">{formatMoney(inv.total)}</td>
                    <td className="num">{formatMoney(inv.remainingAmount)}</td>
                    <td>
                      <span className={`rounded-full px-2 py-0.5 text-xs ${inv.status === "POSTED" ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}`}>
                        {INVOICE_STATUS_LABELS[inv.status] ?? inv.status}
                      </span>
                    </td>
                    <td className="flex gap-1">
                      <button
                        type="button"
                        onClick={async () => setViewing(await apiFetch<InvoiceDetail>(`/api/invoices/${inv.id}`))}
                        className="erp-btn-secondary py-1 px-2 text-xs"
                        title="عرض وطباعة"
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </button>
                      {canEditDelete && inv.status === "POSTED" && (
                        <>
                          <button type="button" onClick={() => void startEdit(inv.id)} className="erp-btn-secondary py-1 px-2 text-xs" title="تعديل">
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button type="button" onClick={() => setDeleting(inv)} className="erp-btn-secondary py-1 px-2 text-xs text-red-600" title="إلغاء / حذف">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
                {invoices.length === 0 && (
                  <tr><td colSpan={10} className="py-10 text-center text-[var(--text-muted)]">لا توجد فواتير مطابقة لمعايير البحث</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "editor" && (
        <form onSubmit={submitInvoice} className="space-y-4">
          <div className="erp-card p-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <h2 className="sm:col-span-2 lg:col-span-4 font-bold text-lg">
              {editingId ? "تعديل فاتورة سابقة (مراجعة موثّقة)" : "إنشاء فاتورة جديدة"}
            </h2>
            <div>
              <label className="mb-1 block text-xs font-medium">نوع الفاتورة</label>
              <select className="erp-input" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as InvoiceListItem["type"] })}>
                <option value="SALES">مبيعات</option>
                {user?.role !== "CASHIER" && <option value="PURCHASE">مشتريات</option>}
                <option value="SALES_RETURN">مرتجع مبيعات</option>
                {user?.role !== "CASHIER" && <option value="PURCHASE_RETURN">مرتجع مشتريات</option>}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">المخزن</label>
              <select className="erp-input" value={form.warehouseId} onChange={(e) => setForm({ ...form, warehouseId: e.target.value })} required>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">العميل / المورد</label>
              <select className="erp-input" value={form.partyId} onChange={(e) => setForm({ ...form, partyId: e.target.value })} required>
                {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">التاريخ</label>
              <input type="date" className="erp-input num" value={form.invoiceDate} onChange={(e) => setForm({ ...form, invoiceDate: e.target.value })} required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">طريقة السداد</label>
              <select className="erp-input" value={form.paymentTerms} onChange={(e) => setForm({ ...form, paymentTerms: e.target.value as "CASH" | "CREDIT" | "PARTIAL" })}>
                <option value="CASH">نقدي</option>
                <option value="CREDIT">آجل</option>
                <option value="PARTIAL">جزئي</option>
              </select>
            </div>
            {form.paymentTerms !== "CREDIT" && (
              <div>
                <label className="mb-1 block text-xs font-medium">قناة الدفع</label>
                <select className="erp-input" value={form.paymentChannelId} onChange={(e) => setForm({ ...form, paymentChannelId: e.target.value })}>
                  {channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
            )}
            {form.paymentTerms === "PARTIAL" && (
              <div>
                <label className="mb-1 block text-xs font-medium">المبلغ المدفوع</label>
                <input type="number" step="0.01" className="erp-input num" value={form.paidAmount} onChange={(e) => setForm({ ...form, paidAmount: e.target.value })} />
              </div>
            )}
            {editingId && (
              <div className="sm:col-span-2 lg:col-span-4">
                <label className="mb-1 block text-xs font-medium text-red-600">سبب التعديل (إلزامي لسجل التدقيق)</label>
                <input className="erp-input" placeholder="مثال: تصحيح كمية الصنف..." value={editReason} onChange={(e) => setEditReason(e.target.value)} required />
              </div>
            )}
          </div>

          <div className="erp-card p-4 space-y-3">
            <BarcodeSearchInput items={items} onSelect={addItemLine} placeholder="أضف صنفاً بالاسم أو الكود أو امسح الباركود..." />
            <div className="overflow-x-auto">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th>الصنف</th>
                    <th>الوحدة</th>
                    <th>الكمية</th>
                    <th>السعر</th>
                    <th>الخصم %</th>
                    <th>الضريبة</th>
                    <th>الإجمالي</th>
                    <th>حذف</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, idx) => {
                    const gross = new Decimal(l.quantity || 0).times(l.unitPrice || 0);
                    const net = gross.minus(gross.times(l.discountRate || 0).dividedBy(100));
                    const lineTot = net.plus(net.times(l.taxRate || 0).dividedBy(100));
                    return (
                      <tr key={idx}>
                        <td className="font-medium">{l.itemName}</td>
                        <td>
                          <select
                            className="erp-input w-28"
                            value={l.unitId}
                            onChange={(e) => {
                              const next = [...lines];
                              next[idx] = { ...next[idx], unitId: e.target.value };
                              setLines(next);
                            }}
                          >
                            {l.unitOptions.map((u) => <option key={u.unitId} value={u.unitId}>{u.label}</option>)}
                          </select>
                        </td>
                        <td>
                          <input type="number" step="0.0001" className="erp-input num w-24" value={l.quantity} onChange={(e) => { const n = [...lines]; n[idx] = { ...n[idx], quantity: e.target.value }; setLines(n); }} />
                        </td>
                        <td>
                          <input type="number" step="0.01" className="erp-input num w-28" value={l.unitPrice} onChange={(e) => { const n = [...lines]; n[idx] = { ...n[idx], unitPrice: e.target.value }; setLines(n); }} />
                        </td>
                        <td>
                          <input type="number" step="0.1" className="erp-input num w-20" value={l.discountRate} onChange={(e) => { const n = [...lines]; n[idx] = { ...n[idx], discountRate: e.target.value }; setLines(n); }} />
                        </td>
                        <td>
                          <select
                            className="erp-input w-28"
                            value={l.taxRateId}
                            onChange={(e) => {
                              const tr = taxRates.find((t) => t.id === e.target.value);
                              const n = [...lines];
                              n[idx] = { ...n[idx], taxRateId: e.target.value, taxRate: tr?.rate ?? "0" };
                              setLines(n);
                            }}
                          >
                            {taxRates.map((t) => <option key={t.id} value={t.id}>{Number(t.rate)}%</option>)}
                          </select>
                        </td>
                        <td className="num font-bold">{formatMoney(lineTot)}</td>
                        <td>
                          <button type="button" onClick={() => setLines(lines.filter((_, i) => i !== idx))} className="erp-btn-secondary py-1 px-2 text-red-600">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {lines.length === 0 && (
                    <tr><td colSpan={8} className="py-8 text-center text-[var(--text-muted)]">استخدم شريط البحث أو قارئ الباركود لإضافة الأصناف</td></tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t pt-4">
              <div className="flex flex-wrap gap-6 text-sm">
                <span>المجموع: <strong className="num">{formatMoney(totals.subtotal)}</strong></span>
                <span>الخصم: <strong className="num">{formatMoney(totals.discount)}</strong></span>
                <span>الضريبة: <strong className="num">{formatMoney(totals.tax)}</strong></span>
                <span className="text-lg">الإجمالي: <strong className="num text-blue-600">{formatMoney(totals.total)}</strong></span>
              </div>
              <button type="submit" className="erp-btn-primary px-6">
                {editingId ? "حفظ تعديلات الفاتورة" : "ترحيل وحفظ الفاتورة"}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* View Invoice Modal */}
      {viewing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="erp-card max-h-[90vh] w-full max-w-3xl overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h2 className="text-lg font-bold">فاتورة {INVOICE_TYPE_LABELS[viewing.type]} - <span className="num">{viewing.invoiceNumber}</span></h2>
                <div className="text-xs text-[var(--text-muted)]">{viewing.party.name} | {formatDate(viewing.invoiceDate)}</div>
              </div>
              <button type="button" onClick={() => setViewing(null)} className="rounded p-1 hover:bg-[var(--bg-subtle)]"><X className="h-5 w-5" /></button>
            </div>

            <table className="erp-table">
              <thead>
                <tr>
                  <th>الصنف</th>
                  <th>الوحدة</th>
                  <th>الكمية</th>
                  <th>السعر</th>
                  <th>الإجمالي</th>
                </tr>
              </thead>
              <tbody>
                {viewing.lines.map((l, i) => (
                  <tr key={i}>
                    <td>{l.item.name}</td>
                    <td>{l.unit.symbol}</td>
                    <td className="num">{formatQty(l.quantity)}</td>
                    <td className="num">{formatMoney(l.unitPrice)}</td>
                    <td className="num font-semibold">{formatMoney(l.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="flex flex-wrap justify-between gap-3 border-t pt-3 text-sm">
              <div className="space-y-1">
                <div>الإجمالي: <strong className="num">{formatMoney(viewing.total)}</strong></div>
                <div>المدفوع: <strong className="num text-emerald-600">{formatMoney(viewing.paidAmount)}</strong> | المتبقي: <strong className="num text-red-600">{formatMoney(viewing.remainingAmount)}</strong></div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => printSingleInvoice(viewing)}
                  className="erp-btn-secondary"
                >
                  <Printer className="h-4 w-4" />
                  <span>طباعة / PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportToExcel(
                      {
                        title: viewing.invoiceNumber,
                        columns: [
                          { key: "item", label: "الصنف" },
                          { key: "unit", label: "الوحدة" },
                          { key: "qty", label: "الكمية", numeric: true },
                          { key: "price", label: "السعر", numeric: true },
                          { key: "total", label: "الإجمالي", numeric: true },
                        ],
                        rows: viewing.lines.map((l) => ({
                          item: l.item.name,
                          unit: l.unit.symbol,
                          qty: formatQty(l.quantity),
                          price: formatMoney(l.unitPrice),
                          total: formatMoney(l.lineTotal),
                        })),
                      },
                      viewing.invoiceNumber,
                    )
                  }
                  className="erp-btn-secondary"
                >
                  تصدير Excel
                </button>
                {canEditDelete && viewing.status === "POSTED" && (
                  <button type="button" onClick={() => void startEdit(viewing.id)} className="erp-btn-primary">
                    تعديل
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <ProtectedDeleteModal
        open={Boolean(deleting)}
        title={`إلغاء الفاتورة: ${deleting?.invoiceNumber ?? ""}`}
        description="سيتم عكس حركات المخزون والقيد المحاسبي والسندات المرتبطة تلقائياً."
        onClose={() => setDeleting(null)}
        onConfirm={async (p) => {
          await apiFetch(`/api/invoices/${deleting!.id}`, { method: "DELETE", body: JSON.stringify(p) });
          toast("تم إلغاء الفاتورة وعكس جميع حركاتها");
          await loadArchive();
        }}
      />
    </div>
  );
}
