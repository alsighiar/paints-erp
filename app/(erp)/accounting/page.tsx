"use client";

import { useCallback, useEffect, useState } from "react";
import Decimal from "decimal.js";
import { BookOpen, Calendar, Lock, Plus, RotateCcw, Trash2, Unlock } from "lucide-react";
import { useSessionUser } from "@/src/components/AuthProvider";
import { ProtectedDeleteModal } from "@/src/components/ProtectedDeleteModal";
import { useToast } from "@/src/components/Toast";
import { ACCOUNT_TYPE_LABELS, formatDate, formatMoney, todayISO } from "@/src/lib/format";
import { apiFetch } from "@/src/lib/offline-store";

type Account = { id: string; code: string; name: string; type: string; normalBalance: string; isPostingAllowed: boolean; isSystem: boolean; parent?: { code: string; name: string } | null };
type JournalEntry = {
  id: string;
  entryNumber: string;
  entryDate: string;
  description: string;
  status: string;
  reversalOf?: { entryNumber: string } | null;
  reversedBy?: { entryNumber: string } | null;
  lines: Array<{ id: string; debit: string; credit: string; description: string | null; account: { code: string; name: string } }>;
};
type FiscalPeriod = { id: string; name: string; startDate: string; endDate: string; status: "OPEN" | "CLOSED" };

export default function AccountingPage() {
  const { user } = useSessionUser();
  const { toast } = useToast();
  const [tab, setTab] = useState<"journals" | "accounts" | "periods">("journals");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [journals, setJournals] = useState<JournalEntry[]>([]);
  const [periods, setPeriods] = useState<FiscalPeriod[]>([]);
  const [reversing, setReversing] = useState<JournalEntry | null>(null);
  const [deletingAcc, setDeletingAcc] = useState<Account | null>(null);

  const [accForm, setAccForm] = useState({ code: "", name: "", type: "EXPENSE", normalBalance: "DEBIT", parentId: "", isPostingAllowed: true });
  const [periodForm, setPeriodForm] = useState({ name: "", startDate: "", endDate: "" });
  const [jeForm, setJeForm] = useState({
    entryDate: todayISO(),
    description: "",
    lines: [
      { accountId: "", debit: "", credit: "", description: "" },
      { accountId: "", debit: "", credit: "", description: "" },
    ],
  });

  const canManage = user?.role === "ADMIN" || user?.role === "ACCOUNTANT";

  const load = useCallback(async () => {
    try {
      const [a, j, p] = await Promise.all([
        apiFetch<Account[]>("/api/accounting/accounts"),
        apiFetch<JournalEntry[]>("/api/accounting/journals"),
        apiFetch<FiscalPeriod[]>("/api/accounting/fiscal-periods"),
      ]);
      setAccounts(a);
      setJournals(j);
      setPeriods(p);
    } catch (err) {
      toast(err instanceof Error ? err.message : "تعذر تحميل البيانات المحاسبية", "error");
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const postingAccounts = accounts.filter((a) => a.isPostingAllowed);
  const totalDebit = jeForm.lines.reduce((s, l) => s.plus(l.debit || 0), new Decimal(0));
  const totalCredit = jeForm.lines.reduce((s, l) => s.plus(l.credit || 0), new Decimal(0));
  const isBalanced = totalDebit.gt(0) && totalDebit.equals(totalCredit);

  async function submitJournal(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/api/accounting/journals", {
        method: "POST",
        body: JSON.stringify({
          entryDate: jeForm.entryDate,
          description: jeForm.description,
          lines: jeForm.lines.map((l) => ({
            accountId: l.accountId,
            description: l.description || null,
            debit: l.debit || "0",
            credit: l.credit || "0",
          })),
        }),
      });
      toast("تم ترحيل القيد المحاسبي المتوازن بنجاح");
      setJeForm({
        entryDate: todayISO(),
        description: "",
        lines: [
          { accountId: "", debit: "", credit: "", description: "" },
          { accountId: "", debit: "", credit: "", description: "" },
        ],
      });
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "فشل ترحيل القيد", "error");
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <BookOpen className="h-6 w-6 text-blue-600" />
            <span>المحاسبة والقيود المزدوجة</span>
          </h1>
          <p className="text-sm text-[var(--text-muted)]">دليل الحسابات، القيود اليومية، القيود العكسية، والفترات المالية</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setTab("journals")} className={tab === "journals" ? "erp-btn-primary" : "erp-btn-secondary"}>القيود اليومية</button>
          <button type="button" onClick={() => setTab("accounts")} className={tab === "accounts" ? "erp-btn-primary" : "erp-btn-secondary"}>دليل الحسابات</button>
          <button type="button" onClick={() => setTab("periods")} className={tab === "periods" ? "erp-btn-primary" : "erp-btn-secondary"}>الفترات المالية</button>
        </div>
      </div>

      {tab === "journals" && (
        <div className="space-y-5">
          {canManage && (
            <form onSubmit={submitJournal} className="erp-card p-5 space-y-4">
              <h2 className="font-bold">إضافة قيد يومية يدوي (قيد مزدوج)</h2>
              <div className="grid gap-3 sm:grid-cols-3">
                <input type="date" className="erp-input num" value={jeForm.entryDate} onChange={(e) => setJeForm({ ...jeForm, entryDate: e.target.value })} required />
                <input className="erp-input sm:col-span-2" placeholder="البيان / الوصف العام للقيد" value={jeForm.description} onChange={(e) => setJeForm({ ...jeForm, description: e.target.value })} required />
              </div>
              <div className="space-y-2">
                {jeForm.lines.map((line, idx) => (
                  <div key={idx} className="grid gap-2 sm:grid-cols-12">
                    <select
                      className="erp-input sm:col-span-5"
                      value={line.accountId}
                      onChange={(e) => {
                        const next = [...jeForm.lines];
                        next[idx] = { ...next[idx], accountId: e.target.value };
                        setJeForm({ ...jeForm, lines: next });
                      }}
                      required
                    >
                      <option value="">اختر الحساب</option>
                      {postingAccounts.map((a) => (
                        <option key={a.id} value={a.id}>{a.code} - {a.name}</option>
                      ))}
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="مدين"
                      className="erp-input num sm:col-span-2"
                      value={line.debit}
                      onChange={(e) => {
                        const next = [...jeForm.lines];
                        next[idx] = { ...next[idx], debit: e.target.value, credit: e.target.value ? "" : next[idx].credit };
                        setJeForm({ ...jeForm, lines: next });
                      }}
                    />
                    <input
                      type="number"
                      step="0.01"
                      placeholder="دائن"
                      className="erp-input num sm:col-span-2"
                      value={line.credit}
                      onChange={(e) => {
                        const next = [...jeForm.lines];
                        next[idx] = { ...next[idx], credit: e.target.value, debit: e.target.value ? "" : next[idx].debit };
                        setJeForm({ ...jeForm, lines: next });
                      }}
                    />
                    <input
                      placeholder="ملاحظة السطر"
                      className="erp-input sm:col-span-2"
                      value={line.description}
                      onChange={(e) => {
                        const next = [...jeForm.lines];
                        next[idx] = { ...next[idx], description: e.target.value };
                        setJeForm({ ...jeForm, lines: next });
                      }}
                    />
                    <button
                      type="button"
                      disabled={jeForm.lines.length <= 2}
                      onClick={() => setJeForm({ ...jeForm, lines: jeForm.lines.filter((_, i) => i !== idx) })}
                      className="erp-btn-secondary sm:col-span-1 text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
                <button
                  type="button"
                  onClick={() => setJeForm({ ...jeForm, lines: [...jeForm.lines, { accountId: "", debit: "", credit: "", description: "" }] })}
                  className="erp-btn-secondary"
                >
                  <Plus className="h-4 w-4" />
                  <span>إضافة سطر</span>
                </button>
                <div className="flex flex-wrap items-center gap-4 text-sm">
                  <span>المدين: <strong className="num">{formatMoney(totalDebit)}</strong></span>
                  <span>الدائن: <strong className="num">{formatMoney(totalCredit)}</strong></span>
                  <span className={isBalanced ? "font-bold text-emerald-600" : "font-bold text-red-600"}>
                    {isBalanced ? "القيد متوازن" : "غير متوازن"}
                  </span>
                  <button type="submit" disabled={!isBalanced} className="erp-btn-primary">ترحيل القيد</button>
                </div>
              </div>
            </form>
          )}

          <div className="space-y-3">
            {journals.map((je) => (
              <div key={je.id} className="erp-card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-[var(--bg-subtle)] px-4 py-2.5 text-sm">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="num font-bold">{je.entryNumber}</span>
                    <span className="num text-[var(--text-muted)]">{formatDate(je.entryDate)}</span>
                    <span className="font-medium">{je.description}</span>
                    {je.reversalOf && <span className="rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800">عكسي للقيد {je.reversalOf.entryNumber}</span>}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`rounded-full px-2 py-0.5 text-xs ${je.status === "POSTED" ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}`}>
                      {je.status === "POSTED" ? "مرحّل" : "معكوس"}
                    </span>
                    {canManage && je.status === "POSTED" && !je.reversalOf && (
                      <button type="button" onClick={() => setReversing(je)} className="erp-btn-secondary py-1 px-2 text-xs text-red-600">
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>عكس القيد</span>
                      </button>
                    )}
                  </div>
                </div>
                <table className="erp-table">
                  <tbody>
                    {je.lines.map((l) => (
                      <tr key={l.id}>
                        <td className="num w-28">{l.account.code}</td>
                        <td className="w-64 font-medium">{l.account.name}</td>
                        <td className="text-[var(--text-muted)]">{l.description ?? "—"}</td>
                        <td className="num w-32 text-emerald-700 dark:text-emerald-400">{Number(l.debit) > 0 ? formatMoney(l.debit) : "—"}</td>
                        <td className="num w-32 text-blue-700 dark:text-blue-400">{Number(l.credit) > 0 ? formatMoney(l.credit) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "accounts" && (
        <div className="grid gap-5 lg:grid-cols-3">
          {canManage && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiFetch("/api/accounting/accounts", { method: "POST", body: JSON.stringify({ ...accForm, parentId: accForm.parentId || null }) });
                  setAccForm({ code: "", name: "", type: "EXPENSE", normalBalance: "DEBIT", parentId: "", isPostingAllowed: true });
                  toast("تمت إضافة الحساب بنجاح");
                  await load();
                } catch (err) {
                  toast(err instanceof Error ? err.message : "فشل الإضافة", "error");
                }
              }}
              className="erp-card p-5 space-y-3 h-fit"
            >
              <h2 className="font-bold">إضافة حساب جديد</h2>
              <input className="erp-input num" placeholder="رمز الحساب (مثال: 5302)" value={accForm.code} onChange={(e) => setAccForm({ ...accForm, code: e.target.value })} required />
              <input className="erp-input" placeholder="اسم الحساب" value={accForm.name} onChange={(e) => setAccForm({ ...accForm, name: e.target.value })} required />
              <select className="erp-input" value={accForm.type} onChange={(e) => setAccForm({ ...accForm, type: e.target.value })}>
                {Object.entries(ACCOUNT_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <select className="erp-input" value={accForm.normalBalance} onChange={(e) => setAccForm({ ...accForm, normalBalance: e.target.value })}>
                <option value="DEBIT">طبيعته مدين</option>
                <option value="CREDIT">طبيعته دائن</option>
              </select>
              <select className="erp-input" value={accForm.parentId} onChange={(e) => setAccForm({ ...accForm, parentId: e.target.value })}>
                <option value="">— حساب رئيسي —</option>
                {accounts.filter((a) => !a.isPostingAllowed).map((a) => <option key={a.id} value={a.id}>{a.code} - {a.name}</option>)}
              </select>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={accForm.isPostingAllowed} onChange={(e) => setAccForm({ ...accForm, isPostingAllowed: e.target.checked })} />
                <span>يقبل الترحيل المباشر</span>
              </label>
              <button type="submit" className="erp-btn-primary w-full">إضافة الحساب</button>
            </form>
          )}
          <div className={`erp-card overflow-x-auto ${canManage ? "lg:col-span-2" : "lg:col-span-3"}`}>
            <table className="erp-table">
              <thead>
                <tr>
                  <th>الكود</th>
                  <th>الاسم</th>
                  <th>التصنيف</th>
                  <th>الطبيعة</th>
                  <th>النوع</th>
                  <th>حذف</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((a) => (
                  <tr key={a.id}>
                    <td className="num font-semibold">{a.code}</td>
                    <td className={a.isPostingAllowed ? "" : "font-bold"}>{a.name}</td>
                    <td>{ACCOUNT_TYPE_LABELS[a.type] ?? a.type}</td>
                    <td>{a.normalBalance === "DEBIT" ? "مدين" : "دائن"}</td>
                    <td className="text-xs">{a.isPostingAllowed ? "فرعي" : "تجميعي"}</td>
                    <td>
                      {canManage && !a.isSystem && (
                        <button type="button" onClick={() => setDeletingAcc(a)} className="erp-btn-secondary py-1 px-2 text-xs text-red-600">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "periods" && (
        <div className="grid gap-5 lg:grid-cols-3">
          {user?.role === "ADMIN" && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiFetch("/api/accounting/fiscal-periods", { method: "POST", body: JSON.stringify(periodForm) });
                  setPeriodForm({ name: "", startDate: "", endDate: "" });
                  toast("تمت إضافة الفترة المالية");
                  await load();
                } catch (err) {
                  toast(err instanceof Error ? err.message : "فشل الإضافة", "error");
                }
              }}
              className="erp-card p-5 space-y-3 h-fit"
            >
              <h2 className="flex items-center gap-2 font-bold"><Calendar className="h-4 w-4" /><span>إنشاء فترة مالية</span></h2>
              <input className="erp-input" placeholder="مثال: السنة المالية 2028" value={periodForm.name} onChange={(e) => setPeriodForm({ ...periodForm, name: e.target.value })} required />
              <input type="date" className="erp-input num" value={periodForm.startDate} onChange={(e) => setPeriodForm({ ...periodForm, startDate: e.target.value })} required />
              <input type="date" className="erp-input num" value={periodForm.endDate} onChange={(e) => setPeriodForm({ ...periodForm, endDate: e.target.value })} required />
              <button type="submit" className="erp-btn-primary w-full">إضافة الفترة</button>
            </form>
          )}
          <div className="erp-card lg:col-span-2 overflow-x-auto">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>اسم الفترة</th>
                  <th>من</th>
                  <th>إلى</th>
                  <th>الحالة</th>
                  <th>إجراء</th>
                </tr>
              </thead>
              <tbody>
                {periods.map((p) => (
                  <tr key={p.id}>
                    <td className="font-semibold">{p.name}</td>
                    <td className="num">{formatDate(p.startDate)}</td>
                    <td className="num">{formatDate(p.endDate)}</td>
                    <td>
                      <span className={`rounded-full px-2 py-0.5 text-xs ${p.status === "OPEN" ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}`}>
                        {p.status === "OPEN" ? "مفتوحة" : "مغلقة"}
                      </span>
                    </td>
                    <td>
                      {user?.role === "ADMIN" && (
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch("/api/accounting/fiscal-periods", {
                              method: "PATCH",
                              body: JSON.stringify({ id: p.id, status: p.status === "OPEN" ? "CLOSED" : "OPEN" }),
                            });
                            toast("تم تحديث حالة الفترة المالية");
                            await load();
                          }}
                          className="erp-btn-secondary py-1 px-2.5 text-xs"
                        >
                          {p.status === "OPEN" ? <><Lock className="h-3.5 w-3.5" /><span>إغلاق</span></> : <><Unlock className="h-3.5 w-3.5" /><span>إعادة فتح</span></>}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ProtectedDeleteModal
        open={Boolean(reversing)}
        title={`عكس القيد: ${reversing?.entryNumber ?? ""}`}
        description="سيتم إنشاء قيد عكسي (Storno) متوازن وإثباته في سجل التدقيق دون حذف القيد الأصلي."
        confirmLabel="تأكيد عكس القيد"
        onClose={() => setReversing(null)}
        onConfirm={async (p) => {
          await apiFetch("/api/accounting/journals/reverse", { method: "POST", body: JSON.stringify({ id: reversing!.id, ...p }) });
          toast("تم إنشاء القيد العكسي بنجاح");
          await load();
        }}
      />

      <ProtectedDeleteModal
        open={Boolean(deletingAcc)}
        title={`حذف الحساب: ${deletingAcc?.name ?? ""}`}
        onClose={() => setDeletingAcc(null)}
        onConfirm={async (p) => {
          await apiFetch("/api/accounting/accounts", { method: "DELETE", body: JSON.stringify({ id: deletingAcc!.id, ...p }) });
          toast("تم حذف الحساب");
          await load();
        }}
      />
    </div>
  );
}
