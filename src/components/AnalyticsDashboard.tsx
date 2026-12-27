"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  PaintBucket,
  ShoppingCart,
  TrendingUp,
  Warehouse,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatMoney } from "@/src/lib/format";
import { apiFetch } from "@/src/lib/offline-store";

type AnalyticsData = {
  kpis: {
    totalSales: string;
    totalPurchases: string;
    grossProfit: string;
    receivables: string;
    payables: string;
    inventoryValue: string;
    lowStockCount: number;
  };
  lowStockItems: Array<{ code: string; name: string; warehouseName: string; qty: string; unit: string }>;
  monthlyTrend: Array<{ month: string; sales: number; purchases: number; netProfit: number }>;
  inventoryByWarehouse: Array<{ warehouseName: string; value: number; itemsCount: number }>;
  paymentChannelsDistribution: Array<{ name: string; type: string; value: number }>;
  topItems: Array<{ code: string; name: string; revenue: number; quantity: number }>;
  mixingUsage: Array<{ code: string; name: string; quantityMl: number; totalCost: number }>;
};

const PALETTE = ["#1e3a8a", "#0f766e", "#475569", "#b45309", "#64748b", "#334155"];

function ChartEmpty({ label }: { label: string }) {
  return (
    <div className="flex h-60 flex-col items-center justify-center gap-2 text-center text-sm text-[var(--text-muted)]">
      <BarChart3 className="h-8 w-8 opacity-40" />
      <span>{label}</span>
    </div>
  );
}

export function AnalyticsDashboard({ currencyCode = "EGP" }: { currencyCode?: string }) {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    apiFetch<AnalyticsData>("/api/reports/analytics")
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "تعذر تحميل التحليلات"))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="erp-card p-8 text-center text-sm text-[var(--text-muted)]">
        جاري تحميل المؤشرات والرسوم البيانية...
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="erp-card p-6 text-sm text-red-700 dark:text-red-300">
        {error ?? "لا توجد بيانات تحليلية متاحة حالياً."}
      </div>
    );
  }

  const hasMonthlyData = data.monthlyTrend.some((m) => m.sales > 0 || m.purchases > 0);
  const hasWarehouseData = data.inventoryByWarehouse.some((w) => w.value > 0);
  const hasChannelsData = data.paymentChannelsDistribution.length > 0;
  const hasTopItems = data.topItems.length > 0;
  const hasMixing = data.mixingUsage.length > 0;

  const kpiCards = [
    { label: "إجمالي المبيعات", value: formatMoney(data.kpis.totalSales), unit: currencyCode, icon: TrendingUp, accent: "text-blue-700 dark:text-blue-400" },
    { label: "إجمالي المشتريات", value: formatMoney(data.kpis.totalPurchases), unit: currencyCode, icon: ShoppingCart, accent: "text-slate-700 dark:text-slate-300" },
    { label: "مجمل الربح", value: formatMoney(data.kpis.grossProfit), unit: currencyCode, icon: BarChart3, accent: "text-emerald-700 dark:text-emerald-400" },
    { label: "ذمم العملاء (مدين)", value: formatMoney(data.kpis.receivables), unit: currencyCode, icon: ArrowDownLeft, accent: "text-blue-700 dark:text-blue-400" },
    { label: "ذمم الموردين (دائن)", value: formatMoney(data.kpis.payables), unit: currencyCode, icon: ArrowUpRight, accent: "text-amber-700 dark:text-amber-400" },
    { label: "قيمة المخزون", value: formatMoney(data.kpis.inventoryValue), unit: currencyCode, icon: Warehouse, accent: "text-slate-700 dark:text-slate-300" },
    { label: "تنبيهات نقص المخزون", value: String(data.kpis.lowStockCount), unit: "صنف", icon: AlertTriangle, accent: data.kpis.lowStockCount > 0 ? "text-red-600 dark:text-red-400" : "text-emerald-600 dark:text-emerald-400" },
  ];

  return (
    <div className="space-y-5">
      {/* KPI Grid */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        {kpiCards.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div key={kpi.label} className="erp-card p-4">
              <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                <span className="truncate">{kpi.label}</span>
                <Icon className={`h-4 w-4 shrink-0 ${kpi.accent}`} />
              </div>
              <div className="mt-2 flex items-baseline gap-1.5">
                <span className="num text-lg font-bold">{kpi.value}</span>
                <span className="text-[11px] text-[var(--text-muted)]">{kpi.unit}</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Charts Row 1 */}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="erp-card p-5">
          <h3 className="mb-4 text-sm font-bold">المبيعات مقابل المشتريات ومجمل الربح (آخر 6 أشهر)</h3>
          {hasMonthlyData ? (
            <div className="h-64 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.monthlyTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip
                    formatter={(val) => formatMoney(Number(val ?? 0))}
                    contentStyle={{ direction: "rtl", borderRadius: "8px", border: "1px solid #cbd5e1" }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="sales" name="المبيعات" fill="#1e3a8a" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="purchases" name="المشتريات" fill="#64748b" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="netProfit" name="الربح" fill="#0f766e" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <ChartEmpty label="لا توجد فواتير مرحّلة في آخر 6 أشهر لعرض الرسم البياني." />
          )}
        </div>

        <div className="erp-card p-5">
          <h3 className="mb-4 text-sm font-bold">قيمة المخزون حسب المخزن</h3>
          {hasWarehouseData ? (
            <div className="h-64 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.inventoryByWarehouse} layout="vertical" margin={{ left: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
                  <XAxis type="number" tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="warehouseName" width={120} tick={{ fontSize: 11 }} />
                  <Tooltip
                    formatter={(val) => `${formatMoney(Number(val ?? 0))} ${currencyCode}`}
                    contentStyle={{ direction: "rtl", borderRadius: "8px", border: "1px solid #cbd5e1" }}
                  />
                  <Bar dataKey="value" name="قيمة المخزون" fill="#334155" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <ChartEmpty label="لا توجد أرصدة مخزنية مسجّلة حتى الآن." />
          )}
        </div>
      </div>

      {/* Charts Row 2 */}
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="erp-card p-5">
          <h3 className="mb-4 text-sm font-bold">توزيع قنوات الدفع والتحصيل</h3>
          {hasChannelsData ? (
            <div className="h-64 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data.paymentChannelsDistribution}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={52}
                    outerRadius={84}
                    paddingAngle={2}
                  >
                    {data.paymentChannelsDistribution.map((entry, idx) => (
                      <Cell key={entry.name} fill={PALETTE[idx % PALETTE.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(val) => `${formatMoney(Number(val ?? 0))} ${currencyCode}`}
                    contentStyle={{ direction: "rtl", borderRadius: "8px", border: "1px solid #cbd5e1" }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <ChartEmpty label="لا توجد سندات قبض أو صرف مرحّلة بعد." />
          )}
        </div>

        <div className="erp-card p-5">
          <h3 className="mb-4 text-sm font-bold">أعلى الأصناف مبيعاً</h3>
          {hasTopItems ? (
            <div className="h-64 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.topItems}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip
                    formatter={(val) => `${formatMoney(Number(val ?? 0))} ${currencyCode}`}
                    contentStyle={{ direction: "rtl", borderRadius: "8px", border: "1px solid #cbd5e1" }}
                  />
                  <Bar dataKey="revenue" name="الإيراد" fill="#0f766e" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <ChartEmpty label="لا توجد مبيعات أصناف مسجّلة حتى الآن." />
          )}
        </div>

        <div className="erp-card p-5">
          <h3 className="mb-4 flex items-center gap-2 text-sm font-bold">
            <PaintBucket className="h-4 w-4 text-amber-700" />
            <span>استهلاك الصبغات في التلوين (مل)</span>
          </h3>
          {hasMixing ? (
            <div className="h-64 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.mixingUsage}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94a3b833" />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip
                    formatter={(val) => `${Number(val ?? 0)} مل`}
                    contentStyle={{ direction: "rtl", borderRadius: "8px", border: "1px solid #cbd5e1" }}
                  />
                  <Bar dataKey="quantityMl" name="الكمية (مل)" fill="#b45309" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <ChartEmpty label="لا توجد أوامر تلوين مكتملة حتى الآن." />
          )}
        </div>
      </div>

      {/* Low Stock Alerts Table */}
      {data.lowStockItems.length > 0 && (
        <div className="erp-card overflow-hidden">
          <div className="flex items-center gap-2 border-b px-4 py-3 text-sm font-bold text-amber-700 dark:text-amber-400">
            <AlertTriangle className="h-4 w-4" />
            <span>أصناف منخفضة الرصيد (أقل من أو تساوي 5 وحدات)</span>
          </div>
          <div className="overflow-x-auto">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>الكود</th>
                  <th>الصنف</th>
                  <th>المخزن</th>
                  <th>الرصيد المتاح</th>
                </tr>
              </thead>
              <tbody>
                {data.lowStockItems.map((it) => (
                  <tr key={`${it.code}-${it.warehouseName}`}>
                    <td className="num font-medium">{it.code}</td>
                    <td>{it.name}</td>
                    <td>{it.warehouseName}</td>
                    <td className="num font-bold text-red-600 dark:text-red-400">
                      {it.qty} {it.unit}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
