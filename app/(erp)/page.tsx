"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  BarChart3,
  FileText,
  Package,
  PaintBucket,
  Receipt,
  ShoppingCart,
  TrendingUp,
  Users,
  Wallet,
  Warehouse,
} from "lucide-react";
import { useSessionUser } from "@/src/components/AuthProvider";
import { AnalyticsDashboard } from "@/src/components/AnalyticsDashboard";
import { formatDate, formatMoney, INVOICE_STATUS_LABELS, INVOICE_TYPE_LABELS } from "@/src/lib/format";
import { apiFetch } from "@/src/lib/offline-store";

type DashboardData = {
  role: string;
  canSeeCosts: boolean;
  canSeeFinancial: boolean;
  itemsCount: number;
  warehousesCount: number;
  partiesCount: number;
  mixingCount: number;
  monthlySales: string;
  monthlyPurchases: string | null;
  monthlyReceipts: string | null;
  monthlyPayments: string | null;
  inventoryValue: string | null;
  recentInvoices: Array<{
    id: string;
    invoiceNumber: string;
    type: string;
    status: string;
    invoiceDate: string;
    total: string;
    party: { name: string };
  }>;
};

export default function DashboardPage() {
  const { user } = useSessionUser();
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<DashboardData>("/api/dashboard")
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "تعذر تحميل الملخص"));
  }, []);

  const kpis = data
    ? [
        {
          label: "صافي مبيعات الشهر",
          value: formatMoney(data.monthlySales),
          suffix: user?.currencyCode ?? "EGP",
          icon: TrendingUp,
          show: true,
        },
        {
          label: "صافي مشتريات الشهر",
          value: data.monthlyPurchases ? formatMoney(data.monthlyPurchases) : "—",
          suffix: user?.currencyCode ?? "EGP",
          icon: ShoppingCart,
          show: data.canSeeCosts,
        },
        {
          label: "قيمة المخزون الحالية",
          value: data.inventoryValue ? formatMoney(data.inventoryValue) : "—",
          suffix: user?.currencyCode ?? "EGP",
          icon: Warehouse,
          show: data.canSeeCosts,
        },
        {
          label: "متحصلات الشهر",
          value: data.monthlyReceipts ? formatMoney(data.monthlyReceipts) : "—",
          suffix: user?.currencyCode ?? "EGP",
          icon: Wallet,
          show: data.canSeeFinancial,
        },
        {
          label: "الأصناف النشطة",
          value: String(data.itemsCount),
          suffix: "صنف",
          icon: Package,
          show: true,
        },
        {
          label: "المخازن النشطة",
          value: String(data.warehousesCount),
          suffix: "مخزن",
          icon: Warehouse,
          show: true,
        },
        {
          label: "العملاء والموردون",
          value: String(data.partiesCount),
          suffix: "طرف",
          icon: Users,
          show: true,
        },
        {
          label: "أوامر التلوين (الشهر)",
          value: String(data.mixingCount),
          suffix: "أمر",
          icon: PaintBucket,
          show: true,
        },
      ].filter((k) => k.show)
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">مرحباً، {user?.name ?? ""}</h1>
          <p className="text-sm text-[var(--text-muted)]">
            ملخص الأداء التشغيلي والمالي للشهر الحالي
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/invoices" className="erp-btn-primary">
            <FileText className="h-4 w-4" />
            <span>فاتورة جديدة</span>
          </Link>
          <Link href="/color-mixing" className="erp-btn-secondary">
            <PaintBucket className="h-4 w-4" />
            <span>تلوين دهان</span>
          </Link>
          <Link href="/reports" className="erp-btn-secondary">
            <BarChart3 className="h-4 w-4" />
            <span>التقارير</span>
          </Link>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div key={kpi.label} className="erp-card p-4">
              <div className="flex items-center justify-between text-sm text-[var(--text-muted)]">
                <span>{kpi.label}</span>
                <Icon className="h-4 w-4" />
              </div>
              <div className="mt-2 flex items-baseline gap-1.5">
                <span className="num text-xl font-bold">{kpi.value}</span>
                <span className="text-xs text-[var(--text-muted)]">{kpi.suffix}</span>
              </div>
            </div>
          );
        })}
      </div>

      {user && user.role !== "CASHIER" && (
        <section className="space-y-3">
          <div>
            <h2 className="text-lg font-bold">التحليلات التنفيذية</h2>
            <p className="text-sm text-[var(--text-muted)]">
              مؤشرات ورسوم بيانية مباشرة من بيانات المنشأة
            </p>
          </div>
          <AnalyticsDashboard currencyCode={user.currencyCode} />
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="erp-card lg:col-span-2">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <h2 className="font-bold">أحدث الفواتير</h2>
            <Link
              href="/invoices"
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
            >
              <span>عرض الأرشيف</span>
              <ArrowLeft className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>رقم الفاتورة</th>
                  <th>النوع</th>
                  <th>العميل / المورد</th>
                  <th>التاريخ</th>
                  <th>الإجمالي</th>
                  <th>الحالة</th>
                </tr>
              </thead>
              <tbody>
                {data?.recentInvoices.length ? (
                  data.recentInvoices.map((inv) => (
                    <tr key={inv.id}>
                      <td className="num font-medium">{inv.invoiceNumber}</td>
                      <td>{INVOICE_TYPE_LABELS[inv.type] ?? inv.type}</td>
                      <td>{inv.party.name}</td>
                      <td className="num">{formatDate(inv.invoiceDate)}</td>
                      <td className="num font-semibold">{formatMoney(inv.total)}</td>
                      <td>
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                            inv.status === "POSTED"
                              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                              : inv.status === "CANCELLED"
                                ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"
                                : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                          }`}
                        >
                          {INVOICE_STATUS_LABELS[inv.status] ?? inv.status}
                        </span>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[var(--text-muted)]">
                      لا توجد فواتير مسجلة حتى الآن
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="erp-card p-4">
          <h2 className="mb-3 font-bold">إجراءات سريعة</h2>
          <div className="space-y-2">
            <Link href="/invoices" className="erp-btn-secondary w-full justify-start">
              <FileText className="h-4 w-4 text-blue-600" />
              <span>إنشاء فاتورة بيع / شراء</span>
            </Link>
            <Link href="/vouchers" className="erp-btn-secondary w-full justify-start">
              <Receipt className="h-4 w-4 text-emerald-600" />
              <span>إصدار سند قبض / صرف</span>
            </Link>
            <Link href="/inventory" className="erp-btn-secondary w-full justify-start">
              <Package className="h-4 w-4 text-slate-600" />
              <span>إدارة المخازن وتحويل الأصناف</span>
            </Link>
            <Link href="/color-mixing" className="erp-btn-secondary w-full justify-start">
              <PaintBucket className="h-4 w-4 text-amber-600" />
              <span>تنفيذ أمر تلوين دهان</span>
            </Link>
            <Link href="/reports" className="erp-btn-secondary w-full justify-start">
              <BarChart3 className="h-4 w-4 text-slate-700" />
              <span>تصدير تقارير Excel و PDF</span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
