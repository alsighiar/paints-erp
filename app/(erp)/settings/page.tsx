"use client";

import { useCallback, useEffect, useState } from "react";
import { Building2, Eye, EyeOff, KeyRound, Plus, Ruler, ShieldCheck, Trash2, Users } from "lucide-react";
import { useSessionUser } from "@/src/components/AuthProvider";
import { ProtectedDeleteModal } from "@/src/components/ProtectedDeleteModal";
import { useToast } from "@/src/components/Toast";
import { formatDateTime, ROLE_LABELS } from "@/src/lib/format";
import { apiFetch } from "@/src/lib/offline-store";

type Unit = { id: string; code: string; name: string; symbol: string; isActive: boolean; _count?: { baseItems: number; itemUnits: number; invoiceLines: number } };
type Branch = { id: string; code: string; name: string; address: string | null; phone: string | null };
type Category = { id: string; code: string; name: string };
type TaxRate = { id: string; code: string; name: string; rate: string };
type UserRow = { id: string; name: string; email: string; role: string; isActive: boolean; branch?: { name: string } | null; lastLoginAt: string | null };
type AuditRow = { id: string; action: string; entityType: string; reason: string | null; createdAt: string; user?: { name: string; role: string } | null };
type TenantSettings = { companyName: string; companyPhone: string | null; companyAddress: string | null; taxNumber: string | null; currencyCode: string; idleTimeoutMinutes: number };

type Tab = "units" | "company" | "security" | "users" | "meta" | "audit";

export default function SettingsPage() {
  const { user, refresh: refreshUser } = useSessionUser();
  const { toast } = useToast();
  const [tab, setTab] = useState<Tab>("units");

  const [units, setUnits] = useState<Unit[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [taxRates, setTaxRates] = useState<TaxRate[]>([]);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditRow[]>([]);
  const [settings, setSettings] = useState<TenantSettings>({
    companyName: "",
    companyPhone: "",
    companyAddress: "",
    taxNumber: "",
    currencyCode: "EGP",
    idleTimeoutMinutes: 30,
  });

  // Unit form
  const [unitForm, setUnitForm] = useState({ code: "", name: "", symbol: "" });
  const [editingUnit, setEditingUnit] = useState<Unit | null>(null);
  const [deletingUnit, setDeletingUnit] = useState<Unit | null>(null);

  // Delete password form
  const [pwForm, setPwForm] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const [showPw, setShowPw] = useState(false);

  // Branch / Category / Tax / User forms
  const [branchForm, setBranchForm] = useState({ code: "", name: "", address: "", phone: "" });
  const [catForm, setCatForm] = useState({ code: "", name: "" });
  const [taxForm, setTaxForm] = useState({ code: "", name: "", rate: "14" });
  const [userForm, setUserForm] = useState({ name: "", email: "", password: "", role: "CASHIER", branchId: "" });

  const loadAll = useCallback(async () => {
    try {
      const [u, b, c, t, s] = await Promise.all([
        apiFetch<Unit[]>("/api/settings/units"),
        apiFetch<Branch[]>("/api/settings/branches"),
        apiFetch<Category[]>("/api/settings/categories"),
        apiFetch<TaxRate[]>("/api/settings/tax-rates"),
        apiFetch<TenantSettings>("/api/settings"),
      ]);
      setUnits(u);
      setBranches(b);
      setCategories(c);
      setTaxRates(t);
      if (s && s.companyName) setSettings(s);

      if (user?.role === "ADMIN") {
        const [usr, logs] = await Promise.all([
          apiFetch<UserRow[]>("/api/settings/users"),
          apiFetch<AuditRow[]>("/api/settings/audit-logs"),
        ]);
        setUsers(usr);
        setAuditLogs(logs);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "تعذر تحميل الإعدادات", "error");
    }
  }, [toast, user?.role]);

  useEffect(() => {
    if (user) void loadAll();
  }, [user, loadAll]);

  if (user && user.role !== "ADMIN") {
    return (
      <div className="erp-card p-8 text-center">
        <ShieldCheck className="mx-auto mb-3 h-10 w-10 text-red-500" />
        <h1 className="text-lg font-bold">صفحة مخصصة لمدير النظام فقط</h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">ليست لديك صلاحية للوصول إلى الإعدادات العامة.</p>
      </div>
    );
  }

  async function submitUnit(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (editingUnit) {
        await apiFetch("/api/settings/units", {
          method: "PATCH",
          body: JSON.stringify({ id: editingUnit.id, ...unitForm }),
        });
        toast("تم تحديث وحدة القياس");
        setEditingUnit(null);
      } else {
        await apiFetch("/api/settings/units", {
          method: "POST",
          body: JSON.stringify(unitForm),
        });
        toast("تمت إضافة وحدة القياس بنجاح");
      }
      setUnitForm({ code: "", name: "", symbol: "" });
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : "فشل حفظ الوحدة", "error");
    }
  }

  async function handleDeleteUnit(payload: { deletePassword: string; reason: string }) {
    if (!deletingUnit) return;
    await apiFetch("/api/settings/units", {
      method: "DELETE",
      body: JSON.stringify({ id: deletingUnit.id, ...payload }),
    });
    toast("تم حذف وحدة القياس");
    await loadAll();
  }

  async function saveCompany(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/api/settings", {
        method: "PATCH",
        body: JSON.stringify({
          companyName: settings.companyName,
          companyPhone: settings.companyPhone || null,
          companyAddress: settings.companyAddress || null,
          taxNumber: settings.taxNumber || null,
          currencyCode: settings.currencyCode,
          idleTimeoutMinutes: Number(settings.idleTimeoutMinutes),
        }),
      });
      toast("تم حفظ إعدادات المنشأة");
      await refreshUser();
    } catch (err) {
      toast(err instanceof Error ? err.message : "فشل الحفظ", "error");
    }
  }

  async function saveDeletePassword(e: React.FormEvent) {
    e.preventDefault();
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      toast("تأكيد كلمة المرور غير مطابق", "error");
      return;
    }
    try {
      await apiFetch("/api/settings/delete-password", {
        method: "POST",
        body: JSON.stringify({
          currentPassword: pwForm.currentPassword,
          newPassword: pwForm.newPassword,
        }),
      });
      toast("تم تحديث كلمة مرور الحذف العالمية بنجاح");
      setPwForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
    } catch (err) {
      toast(err instanceof Error ? err.message : "فشل تحديث كلمة المرور", "error");
    }
  }

  async function addBranch(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/api/settings/branches", { method: "POST", body: JSON.stringify(branchForm) });
      setBranchForm({ code: "", name: "", address: "", phone: "" });
      toast("تمت إضافة الفرع");
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : "فشل الإضافة", "error");
    }
  }

  async function addCategory(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/api/settings/categories", { method: "POST", body: JSON.stringify(catForm) });
      setCatForm({ code: "", name: "" });
      toast("تمت إضافة التصنيف");
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : "فشل الإضافة", "error");
    }
  }

  async function addTaxRate(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/api/settings/tax-rates", { method: "POST", body: JSON.stringify(taxForm) });
      setTaxForm({ code: "", name: "", rate: "14" });
      toast("تمت إضافة معدل الضريبة");
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : "فشل الإضافة", "error");
    }
  }

  async function addUser(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/api/settings/users", {
        method: "POST",
        body: JSON.stringify({ ...userForm, branchId: userForm.branchId || null }),
      });
      setUserForm({ name: "", email: "", password: "", role: "CASHIER", branchId: "" });
      toast("تم إنشاء المستخدم بنجاح");
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : "فشل إنشاء المستخدم", "error");
    }
  }

  const tabs: Array<{ id: Tab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: "units", label: "وحدات القياس الديناميكية", icon: Ruler },
    { id: "company", label: "بيانات المنشأة", icon: Building2 },
    { id: "security", label: "كلمة مرور الحذف", icon: KeyRound },
    { id: "meta", label: "الفروع والتصنيفات والضرائب", icon: Building2 },
    { id: "users", label: "المستخدمون والصلاحيات", icon: Users },
    { id: "audit", label: "سجل التدقيق", icon: ShieldCheck },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">الإعدادات العامة ووحدات القياس</h1>
        <p className="text-sm text-[var(--text-muted)]">
          إدارة وحدات القياس غير المحدودة، بيانات الشركة، كلمة مرور الحذف، والمستخدمين
        </p>
      </div>

      <div className="flex flex-wrap gap-2 border-b pb-3">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={tab === t.id ? "erp-btn-primary" : "erp-btn-secondary"}
            >
              <Icon className="h-4 w-4" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {tab === "units" && (
        <div className="grid gap-5 lg:grid-cols-3">
          <form onSubmit={submitUnit} className="erp-card p-5 space-y-4 h-fit">
            <h2 className="font-bold">{editingUnit ? "تعديل وحدة قياس" : "إضافة وحدة قياس جديدة"}</h2>
            <div>
              <label className="mb-1 block text-sm font-medium">الكود (إنجليزي مختصر)</label>
              <input
                className="erp-input num"
                placeholder="مثال: PAIL / MTR / KG"
                value={unitForm.code}
                onChange={(e) => setUnitForm({ ...unitForm, code: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">اسم الوحدة</label>
              <input
                className="erp-input"
                placeholder="مثال: بستلة / متر / كيلو"
                value={unitForm.name}
                onChange={(e) => setUnitForm({ ...unitForm, name: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">الرمز المختصر للعرض</label>
              <input
                className="erp-input"
                placeholder="مثال: بستلة / م / كجم"
                value={unitForm.symbol}
                onChange={(e) => setUnitForm({ ...unitForm, symbol: e.target.value })}
                required
              />
            </div>
            <div className="flex gap-2">
              <button type="submit" className="erp-btn-primary flex-1">
                <Plus className="h-4 w-4" />
                <span>{editingUnit ? "حفظ التعديل" : "إضافة الوحدة"}</span>
              </button>
              {editingUnit && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingUnit(null);
                    setUnitForm({ code: "", name: "", symbol: "" });
                  }}
                  className="erp-btn-secondary"
                >
                  إلغاء
                </button>
              )}
            </div>
          </form>

          <div className="erp-card lg:col-span-2 overflow-x-auto">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>الكود</th>
                  <th>اسم الوحدة</th>
                  <th>الرمز</th>
                  <th>الارتباطات</th>
                  <th>إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {units.map((u) => {
                  const refs = (u._count?.baseItems ?? 0) + (u._count?.itemUnits ?? 0) + (u._count?.invoiceLines ?? 0);
                  return (
                    <tr key={u.id}>
                      <td className="num font-semibold">{u.code}</td>
                      <td>{u.name}</td>
                      <td>{u.symbol}</td>
                      <td className="num">{refs}</td>
                      <td className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingUnit(u);
                            setUnitForm({ code: u.code, name: u.name, symbol: u.symbol });
                          }}
                          className="erp-btn-secondary py-1 px-2.5 text-xs"
                        >
                          تعديل
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingUnit(u)}
                          className="erp-btn-secondary py-1 px-2.5 text-xs text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "company" && (
        <form onSubmit={saveCompany} className="erp-card max-w-2xl p-6 space-y-4">
          <h2 className="font-bold text-lg">بيانات المنشأة والنظام</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium">اسم الشركة</label>
              <input
                className="erp-input"
                value={settings.companyName}
                onChange={(e) => setSettings({ ...settings, companyName: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">رقم الهاتف</label>
              <input
                className="erp-input num"
                value={settings.companyPhone ?? ""}
                onChange={(e) => setSettings({ ...settings, companyPhone: e.target.value })}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-sm font-medium">العنوان</label>
              <input
                className="erp-input"
                value={settings.companyAddress ?? ""}
                onChange={(e) => setSettings({ ...settings, companyAddress: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">الرقم الضريبي</label>
              <input
                className="erp-input num"
                value={settings.taxNumber ?? ""}
                onChange={(e) => setSettings({ ...settings, taxNumber: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">العملة</label>
              <input
                className="erp-input num"
                value={settings.currencyCode}
                onChange={(e) => setSettings({ ...settings, currencyCode: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">مدة الخروج التلقائي (بالدقائق)</label>
              <input
                type="number"
                min={5}
                max={480}
                className="erp-input num"
                value={settings.idleTimeoutMinutes}
                onChange={(e) => setSettings({ ...settings, idleTimeoutMinutes: Number(e.target.value) })}
              />
            </div>
          </div>
          <button type="submit" className="erp-btn-primary">حفظ الإعدادات</button>
        </form>
      )}

      {tab === "security" && (
        <form onSubmit={saveDeletePassword} className="erp-card max-w-lg p-6 space-y-4">
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-blue-600" />
            <h2 className="font-bold text-lg">تغيير كلمة مرور الحذف العالمية</h2>
          </div>
          <p className="text-sm text-[var(--text-muted)]">
            تُستخدم هذه الكلمة لتأكيد أي عملية حذف أو إلغاء أو عكس قيد في جميع شاشات النظام.
          </p>
          <div>
            <label className="mb-1 block text-sm font-medium">كلمة مرور الحذف الحالية</label>
            <div className="relative">
              <input
                type={showPw ? "text" : "password"}
                className="erp-input pl-10"
                value={pwForm.currentPassword}
                onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
                required
              />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
              >
                {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">كلمة مرور الحذف الجديدة</label>
            <input
              type={showPw ? "text" : "password"}
              className="erp-input"
              value={pwForm.newPassword}
              onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">تأكيد كلمة المرور الجديدة</label>
            <input
              type={showPw ? "text" : "password"}
              className="erp-input"
              value={pwForm.confirmPassword}
              onChange={(e) => setPwForm({ ...pwForm, confirmPassword: e.target.value })}
              required
            />
          </div>
          <button type="submit" className="erp-btn-primary">تحديث كلمة مرور الحذف</button>
        </form>
      )}

      {tab === "meta" && (
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="erp-card p-4 space-y-3">
            <h3 className="font-bold">الفروع</h3>
            <form onSubmit={addBranch} className="space-y-2">
              <input className="erp-input num" placeholder="كود الفرع (BR-02)" value={branchForm.code} onChange={(e) => setBranchForm({ ...branchForm, code: e.target.value })} required />
              <input className="erp-input" placeholder="اسم الفرع" value={branchForm.name} onChange={(e) => setBranchForm({ ...branchForm, name: e.target.value })} required />
              <input className="erp-input" placeholder="العنوان" value={branchForm.address} onChange={(e) => setBranchForm({ ...branchForm, address: e.target.value })} />
              <button type="submit" className="erp-btn-primary w-full">إضافة فرع</button>
            </form>
            <ul className="divide-y text-sm">
              {branches.map((b) => (
                <li key={b.id} className="py-2 flex justify-between">
                  <span>{b.name}</span>
                  <span className="num text-[var(--text-muted)]">{b.code}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="erp-card p-4 space-y-3">
            <h3 className="font-bold">تصنيفات الأصناف</h3>
            <form onSubmit={addCategory} className="space-y-2">
              <input className="erp-input num" placeholder="الكود (CAT-01)" value={catForm.code} onChange={(e) => setCatForm({ ...catForm, code: e.target.value })} required />
              <input className="erp-input" placeholder="اسم التصنيف" value={catForm.name} onChange={(e) => setCatForm({ ...catForm, name: e.target.value })} required />
              <button type="submit" className="erp-btn-primary w-full">إضافة تصنيف</button>
            </form>
            <ul className="divide-y text-sm">
              {categories.map((c) => (
                <li key={c.id} className="py-2 flex justify-between">
                  <span>{c.name}</span>
                  <span className="num text-[var(--text-muted)]">{c.code}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="erp-card p-4 space-y-3">
            <h3 className="font-bold">معدلات الضرائب</h3>
            <form onSubmit={addTaxRate} className="space-y-2">
              <input className="erp-input num" placeholder="الكود (VAT-14)" value={taxForm.code} onChange={(e) => setTaxForm({ ...taxForm, code: e.target.value })} required />
              <input className="erp-input" placeholder="الاسم" value={taxForm.name} onChange={(e) => setTaxForm({ ...taxForm, name: e.target.value })} required />
              <input type="number" step="0.01" className="erp-input num" placeholder="النسبة %" value={taxForm.rate} onChange={(e) => setTaxForm({ ...taxForm, rate: e.target.value })} required />
              <button type="submit" className="erp-btn-primary w-full">إضافة ضريبة</button>
            </form>
            <ul className="divide-y text-sm">
              {taxRates.map((t) => (
                <li key={t.id} className="py-2 flex justify-between">
                  <span>{t.name}</span>
                  <span className="num font-medium">{Number(t.rate)}%</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {tab === "users" && (
        <div className="grid gap-5 lg:grid-cols-3">
          <form onSubmit={addUser} className="erp-card p-5 space-y-3 h-fit">
            <h2 className="font-bold">إضافة مستخدم جديد</h2>
            <input className="erp-input" placeholder="الاسم الكامل" value={userForm.name} onChange={(e) => setUserForm({ ...userForm, name: e.target.value })} required />
            <input type="email" dir="ltr" className="erp-input text-right" placeholder="email@paints.local" value={userForm.email} onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} required />
            <input type="password" className="erp-input" placeholder="كلمة المرور (6 أحرف+)" value={userForm.password} onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} required />
            <select className="erp-input" value={userForm.role} onChange={(e) => setUserForm({ ...userForm, role: e.target.value })}>
              {Object.entries(ROLE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
            <select className="erp-input" value={userForm.branchId} onChange={(e) => setUserForm({ ...userForm, branchId: e.target.value })}>
              <option value="">— كل الفروع / بدون فرع محدد —</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
            <button type="submit" className="erp-btn-primary w-full">إنشاء المستخدم</button>
          </form>

          <div className="erp-card lg:col-span-2 overflow-x-auto">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>الاسم</th>
                  <th>البريد الإلكتروني</th>
                  <th>الصلاحية</th>
                  <th>الفرع</th>
                  <th>آخر دخول</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="font-medium">{u.name}</td>
                    <td className="num">{u.email}</td>
                    <td>{ROLE_LABELS[u.role] ?? u.role}</td>
                    <td>{u.branch?.name ?? "—"}</td>
                    <td className="num text-xs">{formatDateTime(u.lastLoginAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "audit" && (
        <div className="erp-card overflow-x-auto">
          <table className="erp-table">
            <thead>
              <tr>
                <th>التاريخ والوقت</th>
                <th>المستخدم</th>
                <th>الإجراء</th>
                <th>الكيان</th>
                <th>السبب</th>
              </tr>
            </thead>
            <tbody>
              {auditLogs.map((l) => (
                <tr key={l.id}>
                  <td className="num text-xs">{formatDateTime(l.createdAt)}</td>
                  <td>{l.user?.name ?? "النظام"}</td>
                  <td className="num font-medium">{l.action}</td>
                  <td className="num">{l.entityType}</td>
                  <td>{l.reason ?? "—"}</td>
                </tr>
              ))}
              {auditLogs.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-[var(--text-muted)]">لا توجد سجلات تدقيق بعد</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <ProtectedDeleteModal
        open={Boolean(deletingUnit)}
        title={`حذف وحدة القياس: ${deletingUnit?.name ?? ""}`}
        onClose={() => setDeletingUnit(null)}
        onConfirm={handleDeleteUnit}
      />
    </div>
  );
}
