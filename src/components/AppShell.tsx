"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  BookOpen,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  PaintBucket,
  Receipt,
  Settings,
  Sun,
  Users,
  X,
} from "lucide-react";
import { ROLE_LABELS } from "@/src/lib/format";
import { AuthProvider, useSessionUser } from "./AuthProvider";
import { OfflineIndicator } from "./OfflineIndicator";

type NavItem = {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: Array<"ADMIN" | "ACCOUNTANT" | "CASHIER" | "STOREKEEPER" | "AUDITOR">;
};

const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "لوحة التحكم", icon: LayoutDashboard, roles: ["ADMIN", "ACCOUNTANT", "CASHIER", "STOREKEEPER", "AUDITOR"] },
  { href: "/invoices", label: "الفواتير والأرشيف", icon: FileText, roles: ["ADMIN", "ACCOUNTANT", "CASHIER", "AUDITOR"] },
  { href: "/inventory", label: "المخازن والأصناف", icon: Package, roles: ["ADMIN", "ACCOUNTANT", "STOREKEEPER", "AUDITOR"] },
  { href: "/color-mixing", label: "تلوين الدهانات", icon: PaintBucket, roles: ["ADMIN", "ACCOUNTANT", "STOREKEEPER", "AUDITOR"] },
  { href: "/vouchers", label: "السندات والخزينة", icon: Receipt, roles: ["ADMIN", "ACCOUNTANT", "CASHIER", "AUDITOR"] },
  { href: "/parties", label: "العملاء والموردون", icon: Users, roles: ["ADMIN", "ACCOUNTANT", "CASHIER", "AUDITOR"] },
  { href: "/accounting", label: "المحاسبة والقيود", icon: BookOpen, roles: ["ADMIN", "ACCOUNTANT", "AUDITOR"] },
  { href: "/reports", label: "مركز التقارير", icon: BarChart3, roles: ["ADMIN", "ACCOUNTANT", "STOREKEEPER", "AUDITOR"] },
  { href: "/settings", label: "الإعدادات والوحدات", icon: Settings, roles: ["ADMIN"] },
];

function ShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, loading, logout } = useSessionUser();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem("erp_theme");
    const isDark = saved === "dark";
    setDark(isDark);
    document.documentElement.classList.toggle("dark", isDark);
  }, []);

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    localStorage.setItem("erp_theme", next ? "dark" : "light");
    document.documentElement.classList.toggle("dark", next);
  }

  const visibleNav = user
    ? NAV_ITEMS.filter((item) => item.roles.includes(user.role))
    : NAV_ITEMS.slice(0, 1);

  return (
    <div className="flex min-h-screen bg-[var(--bg-page)]">
      {/* Mobile backdrop */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 lg:hidden"
          onClick={() => setDrawerOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 right-0 z-40 flex w-64 flex-col border-l bg-[var(--bg-surface)] transition-transform duration-200 lg:static lg:translate-x-0 ${
          drawerOpen ? "translate-x-0" : "translate-x-full"
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b px-4">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white dark:bg-blue-600">
              <PaintBucket className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold leading-tight">ERP الدهانات</div>
              <div className="truncate text-[11px] text-[var(--text-muted)]">ومواد البناء</div>
            </div>
          </Link>
          <button
            type="button"
            className="rounded p-1 lg:hidden"
            onClick={() => setDrawerOpen(false)}
            aria-label="إغلاق القائمة"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setDrawerOpen(false)}
                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  active
                    ? "bg-blue-600 text-white"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t p-3">
          {user && (
            <div className="mb-2 rounded-lg bg-[var(--bg-subtle)] px-3 py-2">
              <div className="truncate text-sm font-semibold">{user.name}</div>
              <div className="truncate text-xs text-[var(--text-muted)]">
                {ROLE_LABELS[user.role] ?? user.role}
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => void logout()}
            className="flex w-full items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
          >
            <LogOut className="h-4 w-4" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b bg-[var(--bg-surface)] px-4 lg:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="rounded-lg border p-2 lg:hidden"
              aria-label="فتح القائمة"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="truncate text-sm font-semibold text-[var(--text-secondary)]">
              {user?.tenantName ?? "نظام إدارة الدهانات ومواد البناء"}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <OfflineIndicator />
            <button
              type="button"
              onClick={toggleTheme}
              className="rounded-lg border p-2 hover:bg-[var(--bg-subtle)]"
              aria-label={dark ? "تفعيل الوضع الفاتح" : "تفعيل الوضع الداكن"}
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6">
          {loading ? (
            <div className="flex h-64 items-center justify-center text-sm text-[var(--text-muted)]">
              جاري تحميل النظام...
            </div>
          ) : (
            children
          )}
        </main>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <ShellInner>{children}</ShellInner>
    </AuthProvider>
  );
}
