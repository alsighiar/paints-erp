"use client";

import { useCallback, useEffect, useState } from "react";
import { BarChart3 } from "lucide-react";
import { useSessionUser } from "@/src/components/AuthProvider";
import { ExportButtons } from "@/src/components/ExportButtons";
import { useToast } from "@/src/components/Toast";
import {
  ACCOUNT_TYPE_LABELS,
  CHANNEL_TYPE_LABELS,
  formatMoney,
  formatQty,
  INVOICE_TYPE_LABELS,
  PARTY_TYPE_LABELS,
  startOfMonthISO,
  todayISO,
} from "@/src/lib/format";
import { apiFetch } from "@/src/lib/offline-store";

type ReportType = "stock" | "treasury" | "sales" | "parties" | "mixing" | "trial-balance";

const REPORT_TABS: Array<{ id: ReportType; label: string; roles: string[] }> = [
  { id: "treasury", label: "الخزينة وقنوات الدفع", roles: ["ADMIN", "ACCOUNTANT", "AUDITOR"] },
  { id: "stock", label: "أرصدة المخازن والأصناف", roles: ["ADMIN", "ACCOUNTANT", "STOREKEEPER", "AUDITOR"] },
  { id: "sales", label: "المبيعات والمشتريات", roles: ["ADMIN", "ACCOUNTANT", "AUDITOR"] },
  { id: "parties", label: "كشوف حساب العملاء والموردين", roles: ["ADMIN", "ACCOUNTANT", "AUDITOR"] },
  { id: "mixing", label: "تكاليف تلوين الدهانات", roles: ["ADMIN", "ACCOUNTANT", "STOREKEEPER", "AUDITOR"] },
  { id: "trial-balance", label: "ميزان المراجعة", roles: ["ADMIN", "ACCOUNTANT", "AUDITOR"] },
];

export default function ReportsPage() {
  const { user } = useSessionUser();
  const { toast } = useToast();
  const [reportType, setReportType] = useState<ReportType>("stock");
  const [filters, setFilters] = useState({
    fromDate: startOfMonthISO(),
    toDate: todayISO(),
    branchId: "",
    warehouseId: "",
    mode: "summary" as "summary" | "detailed",
  });
  const [branches, setBranches] = useState<Array<{ id: string; name: string }>>([]);
  const [warehouses, setWarehouses] = useState<Array<{ id: string; name: string }>>([]);
  const [data, setData] = useState<{ rows: Record<string, unknown>[]; summary: Record<string, unknown> } | null>(null);
  const [loading, setLoading] = useState(false);

  const visibleTabs = user ? REPORT_TABS.filter((t) => t.roles.includes(user.role)) : REPORT_TABS;

  useEffect(() => {
    Promise.all([
      apiFetch<Array<{ id: string; name: string }>>("/api/settings/branches"),
      apiFetch<Array<{ id: string; name: string }>>("/api/inventory/warehouses"),
    ])
      .then(([b, w]) => {
        setBranches(b);
        setWarehouses(w);
      })
      .catch(() => {});
  }, []);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ type: reportType, mode: filters.mode });
      if (filters.fromDate) qs.set("fromDate", filters.fromDate);
      if (filters.toDate) qs.set("toDate", filters.toDate);
      if (filters.branchId) qs.set("branchId", filters.branchId);
      if (filters.warehouseId) qs.set("warehouseId", filters.warehouseId);
      const res = await apiFetch<{ rows: Record<string, unknown>[]; summary: Record<string, unknown> }>(
        `/api/reports?${qs.toString()}`,
      );
      setData(res);
    } catch (err) {
      toast(err instanceof Error ? err.message : "تعذر تحميل التقرير", "error");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [filters, reportType, toast]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const currentTab = REPORT_TABS.find((t) => t.id === reportType);
  const rows = data?.rows ?? [];

  function getExportConfig() {
    switch (reportType) {
      case "treasury":
        return {
          columns: [
            { key: "code", label: "الكود" },
            { key: "name", label: "قناة الدفع" },
            { key: "typeLabel", label: "النوع" },
            { key: "totalIn", label: "إجمالي الوارد", numeric: true },
            { key: "totalOut", label: "إجمالي المنصرف", numeric: true },
            { key: "netBalance", label: "صافي الرصيد", numeric: true },
          ],
          rows: rows.map((r) => ({
            code: String(r.code),
            name: String(r.name),
            typeLabel: CHANNEL_TYPE_LABELS[String(r.type)] ?? String(r.type),
            totalIn: formatMoney(String(r.totalIn)),
            totalOut: formatMoney(String(r.totalOut)),
            netBalance: formatMoney(String(r.netBalance)),
          })),
        };
      case "stock":
        return {
          columns: [
            { key: "warehouseName", label: "المخزن" },
            { key: "itemCode", label: "الكود" },
            { key: "barcode", label: "الباركود" },
            { key: "itemName", label: "الصنف" },
            { key: "unit", label: "الوحدة" },
            { key: "qty", label: "الرصيد", numeric: true },
            { key: "wac", label: "متوسط التكلفة", numeric: true },
            { key: "value", label: "القيمة", numeric: true },
          ],
          rows: rows.map((r) => ({
            warehouseName: String(r.warehouseName),
            itemCode: String(r.itemCode),
            barcode: String(r.barcode),
            itemName: String(r.itemName),
            unit: String(r.unit),
            qty: formatQty(String(r.quantityOnHand)),
            wac: formatMoney(String(r.weightedAverageCost)),
            value: formatMoney(String(r.inventoryValue)),
          })),
        };
      case "sales":
        return {
          columns: [
            { key: "invoiceNumber", label: "رقم الفاتورة" },
            { key: "date", label: "التاريخ" },
            { key: "typeLabel", label: "النوع" },
            { key: "partyName", label: "الطرف" },
            { key: "warehouseName", label: "المخزن" },
            { key: "total", label: "الإجمالي", numeric: true },
          ],
          rows: rows.map((r) => ({
            invoiceNumber: String(r.invoiceNumber),
            date: String(r.date),
            typeLabel: INVOICE_TYPE_LABELS[String(r.type)] ?? String(r.type),
            partyName: String(r.partyName),
            warehouseName: String(r.warehouseName),
            total: formatMoney(String(r.total)),
          })),
        };
      case "parties":
        return {
          columns: [
            { key: "code", label: "الكود" },
            { key: "name", label: "الاسم" },
            { key: "typeLabel", label: "النوع" },
            { key: "openingBalance", label: "افتتاحي", numeric: true },
            { key: "totalDebit", label: "مدين", numeric: true },
            { key: "totalCredit", label: "دائن", numeric: true },
            { key: "closingBalance", label: "الرصيد الختامي", numeric: true },
          ],
          rows: rows.map((r) => ({
            code: String(r.code),
            name: String(r.name),
            typeLabel: PARTY_TYPE_LABELS[String(r.type)] ?? String(r.type),
            openingBalance: formatMoney(String(r.openingBalance)),
            totalDebit: formatMoney(String(r.totalDebit)),
            totalCredit: formatMoney(String(r.totalCredit)),
            closingBalance: formatMoney(String(r.closingBalance)),
          })),
        };
      case "mixing":
        return {
          columns: [
            { key: "orderNumber", label: "رقم الأمر" },
            { key: "date", label: "التاريخ" },
            { key: "formulaName", label: "التركيبة" },
            { key: "warehouseName", label: "المخزن" },
            { key: "outputQuantity", label: "الكمية", numeric: true },
            { key: "actualUnitCost", label: "تكلفة الوحدة", numeric: true },
            { key: "actualTotalCost", label: "التكلفة الإجمالية", numeric: true },
          ],
          rows: rows.map((r) => ({
            orderNumber: String(r.orderNumber),
            date: String(r.date),
            formulaName: String(r.formulaName),
            warehouseName: String(r.warehouseName),
            outputQuantity: formatQty(String(r.outputQuantity)),
            actualUnitCost: formatMoney(String(r.actualUnitCost)),
            actualTotalCost: formatMoney(String(r.actualTotalCost)),
          })),
        };
      case "trial-balance":
        return {
          columns: [
            { key: "code", label: "الكود" },
            { key: "name", label: "الحساب" },
            { key: "typeLabel", label: "التصنيف" },
            { key: "totalDebit", label: "مجموع مدين", numeric: true },
            { key: "totalCredit", label: "مجموع دائن", numeric: true },
            { key: "balanceDebit", label: "رصيد مدين", numeric: true },
            { key: "balanceCredit", label: "رصيد دائن", numeric: true },
          ],
          rows: rows.map((r) => ({
            code: String(r.code),
            name: String(r.name),
            typeLabel: ACCOUNT_TYPE_LABELS[String(r.type)] ?? String(r.type),
            totalDebit: formatMoney(String(r.totalDebit)),
            totalCredit: formatMoney(String(r.totalCredit)),
            balanceDebit: formatMoney(String(r.balanceDebit)),
            balanceCredit: formatMoney(String(r.balanceCredit)),
          })),
        };
    }
  }

  const exportCfg = getExportConfig();

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <BarChart3 className="h-6 w-6 text-blue-600" />
            <span>مركز التقارير الموحّد</span>
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            6 تقارير تشغيلية ومالية مع فلاتر موحدة وتصدير مباشر إلى Excel و PDF عربي
          </p>
        </div>
        <ExportButtons
          title={currentTab?.label ?? "تقرير"}
          subtitle={`من ${filters.fromDate} إلى ${filters.toDate} | ${filters.mode === "detailed" ? "تفصيلي" : "إجمالي"}`}
          fileName={`report-${reportType}`}
          columns={exportCfg.columns as Array<{ key: string; label: string }>}
          rows={exportCfg.rows as Record<string, string>[]}
        />
      </div>

      <div className="flex flex-wrap gap-2 border-b pb-3">
        {visibleTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setReportType(t.id)}
            className={reportType === t.id ? "erp-btn-primary" : "erp-btn-secondary"}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="erp-card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
        <div>
          <label className="mb-1 block text-xs text-[var(--text-muted)]">من تاريخ</label>
          <input type="date" className="erp-input num" value={filters.fromDate} onChange={(e) => setFilters({ ...filters, fromDate: e.target.value })} />
        </div>
        <div>
          <label className="mb-1 block text-xs text-[var(--text-muted)]">إلى تاريخ</label>
          <input type="date" className="erp-input num" value={filters.toDate} onChange={(e) => setFilters({ ...filters, toDate: e.target.value })} />
        </div>
        <div>
          <label className="mb-1 block text-xs text-[var(--text-muted)]">الفرع</label>
          <select className="erp-input" value={filters.branchId} onChange={(e) => setFilters({ ...filters, branchId: e.target.value })}>
            <option value="">كل الفروع</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs text-[var(--text-muted)]">المخزن</label>
          <select className="erp-input" value={filters.warehouseId} onChange={(e) => setFilters({ ...filters, warehouseId: e.target.value })}>
            <option value="">كل المخازن</option>
            {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs text-[var(--text-muted)]">نوع العرض</label>
          <select className="erp-input" value={filters.mode} onChange={(e) => setFilters({ ...filters, mode: e.target.value as "summary" | "detailed" })}>
            <option value="summary">إجمالي (مختصر)</option>
            <option value="detailed">تفصيلي</option>
          </select>
        </div>
      </div>

      {data?.summary && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Object.entries(data.summary).map(([k, v]) => {
            const labels: Record<string, string> = {
              totalIn: "إجمالي الوارد",
              totalOut: "إجمالي المنصرف",
              netBalance: "صافي الرصيد",
              itemsCount: "عدد السجلات",
              totalQty: "إجمالي الكمية",
              totalValue: "إجمالي القيمة",
              salesTotal: "إجمالي المبيعات",
              salesReturns: "مرتجعات المبيعات",
              netSales: "صافي المبيعات",
              purchasesTotal: "إجمالي المشتريات",
              purchaseReturns: "مرتجعات المشتريات",
              netPurchases: "صافي المشتريات",
              count: "عدد الفواتير",
              partiesCount: "عدد الأطراف",
              ordersCount: "عدد الأوامر",
              totalCost: "إجمالي التكلفة",
              totalDebit: "إجمالي المدين",
              totalCredit: "إجمالي الدائن",
              balanceDebit: "رصيد مدين",
              balanceCredit: "رصيد دائن",
              isBalanced: "حالة التوازن",
            };
            return (
              <div key={k} className="erp-card p-3">
                <div className="text-xs text-[var(--text-muted)]">{labels[k] ?? k}</div>
                <div className="num mt-1 text-lg font-bold">
                  {typeof v === "boolean" ? (v ? "متوازن" : "غير متوازن") : String(v)}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="erp-card overflow-x-auto">
        <table className="erp-table">
          <thead>
            <tr>
              {exportCfg.columns.map((c) => (
                <th key={String(c.key)}>{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={exportCfg.columns.length} className="py-10 text-center text-[var(--text-muted)]">جاري إعداد التقرير...</td></tr>
            ) : exportCfg.rows.length === 0 ? (
              <tr><td colSpan={exportCfg.columns.length} className="py-10 text-center text-[var(--text-muted)]">لا توجد بيانات مطابقة في الفترة المحددة</td></tr>
            ) : (
              (exportCfg.rows as Record<string, string>[]).map((r, i) => (
                <tr key={i}>
                  {exportCfg.columns.map((c) => (
                    <td key={String(c.key)} className="num">{r[String(c.key)]}</td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
