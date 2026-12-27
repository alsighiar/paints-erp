"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, Receipt, Trash2, Wallet } from "lucide-react";
import { useSessionUser } from "@/src/components/AuthProvider";
import { ExportButtons } from "@/src/components/ExportButtons";
import { ProtectedDeleteModal } from "@/src/components/ProtectedDeleteModal";
import { useToast } from "@/src/components/Toast";
import {
  CHANNEL_TYPE_LABELS,
  formatDate,
  formatMoney,
  startOfMonthISO,
  todayISO,
  VOUCHER_TYPE_LABELS,
} from "@/src/lib/format";
import { apiFetch } from "@/src/lib/offline-store";

type Voucher = {
  id: string;
  voucherNumber: string;
  type: "RECEIPT" | "PAYMENT";
  status: string;
  voucherDate: string;
  amount: string;
  referenceNumber: string | null;
  checkNumber: string | null;
  notes: string | null;
  party: { id: string; name: string };
  paymentChannel: { id: string; name: string; type: string };
  journalEntry?: { entryNumber: string } | null;
};

type Channel = { id: string; code: string; name: string; type: string; account: { code: string; name: string } };
type Account = { id: string; code: string; name: string; isPostingAllowed: boolean };
type Party = { id: string; name: string; code: string };
type Branch = { id: string; name: string };

export default function VouchersPage() {
  const { user } = useSessionUser();
  const { toast } = useToast();
  const [tab, setTab] = useState<"vouchers" | "channels">("vouchers");
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [parties, setParties] = useState<Party[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [filters, setFilters] = useState({ fromDate: startOfMonthISO(), toDate: todayISO(), type: "" });
  const [deletingVoucher, setDeletingVoucher] = useState<Voucher | null>(null);
  const [deletingChannel, setDeletingChannel] = useState<Channel | null>(null);

  const [vForm, setVForm] = useState({
    type: "RECEIPT" as "RECEIPT" | "PAYMENT",
    branchId: "",
    partyId: "",
    paymentChannelId: "",
    voucherDate: todayISO(),
    amount: "",
    referenceNumber: "",
    checkNumber: "",
    checkDueDate: "",
    notes: "",
  });

  const [cForm, setCForm] = useState({ code: "", name: "", type: "CASH", accountId: "" });

  const canCancel = user?.role === "ADMIN" || user?.role === "ACCOUNTANT";
  const canCreate = user?.role !== "AUDITOR" && user?.role !== "STOREKEEPER";

  const load = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (filters.fromDate) qs.set("fromDate", filters.fromDate);
      if (filters.toDate) qs.set("toDate", filters.toDate);
      if (filters.type) qs.set("type", filters.type);
      const [vs, chs, ps, brs, accs] = await Promise.all([
        apiFetch<Voucher[]>(`/api/vouchers?${qs.toString()}`),
        apiFetch<Channel[]>("/api/payment-channels"),
        apiFetch<Party[]>("/api/parties"),
        apiFetch<Branch[]>("/api/settings/branches"),
        apiFetch<Account[]>("/api/accounting/accounts"),
      ]);
      setVouchers(vs);
      setChannels(chs);
      setParties(ps);
      setBranches(brs);
      setAccounts(accs.filter((a) => a.isPostingAllowed));
      setVForm((f) => ({
        ...f,
        branchId: f.branchId || brs[0]?.id || "",
        partyId: f.partyId || ps[0]?.id || "",
        paymentChannelId: f.paymentChannelId || chs[0]?.id || "",
      }));
    } catch (err) {
      toast(err instanceof Error ? err.message : "تعذر تحميل السندات", "error");
    }
  }, [filters, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  async function submitVoucher(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/api/vouchers", {
        method: "POST",
        body: JSON.stringify({
          ...vForm,
          checkDueDate: vForm.checkDueDate || null,
          checkNumber: vForm.checkNumber || null,
          referenceNumber: vForm.referenceNumber || null,
          notes: vForm.notes || null,
        }),
      });
      toast("تم إصدار السند وترحيل القيد المحاسبي بنجاح");
      setVForm((f) => ({ ...f, amount: "", referenceNumber: "", checkNumber: "", notes: "" }));
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "فشل إصدار السند", "error");
    }
  }

  async function submitChannel(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/api/payment-channels", { method: "POST", body: JSON.stringify(cForm) });
      setCForm({ code: "", name: "", type: "CASH", accountId: "" });
      toast("تمت إضافة قناة الدفع بنجاح");
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "فشل الإضافة", "error");
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <Receipt className="h-6 w-6 text-emerald-600" />
            <span>السندات والخزينة وقنوات الدفع</span>
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            سندات القبض والصرف المرتبطة بالخزينة والبنوك والمحافظ الإلكترونية والشيكات
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => setTab("vouchers")} className={tab === "vouchers" ? "erp-btn-primary" : "erp-btn-secondary"}>
            <Receipt className="h-4 w-4" />
            <span>السندات</span>
          </button>
          {canCancel && (
            <button type="button" onClick={() => setTab("channels")} className={tab === "channels" ? "erp-btn-primary" : "erp-btn-secondary"}>
              <Wallet className="h-4 w-4" />
              <span>قنوات الدفع</span>
            </button>
          )}
        </div>
      </div>

      {tab === "vouchers" && (
        <>
          {canCreate && (
            <form onSubmit={submitVoucher} className="erp-card grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4">
              <h2 className="sm:col-span-2 lg:col-span-4 font-bold">إصدار سند جديد</h2>
              <select className="erp-input" value={vForm.type} onChange={(e) => setVForm({ ...vForm, type: e.target.value as "RECEIPT" | "PAYMENT" })}>
                <option value="RECEIPT">سند قبض</option>
                {user?.role !== "CASHIER" && <option value="PAYMENT">سند صرف</option>}
              </select>
              <select className="erp-input" value={vForm.partyId} onChange={(e) => setVForm({ ...vForm, partyId: e.target.value })} required>
                {parties.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
              <select className="erp-input" value={vForm.paymentChannelId} onChange={(e) => setVForm({ ...vForm, paymentChannelId: e.target.value })} required>
                {channels.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <input type="number" step="0.01" className="erp-input num" placeholder="المبلغ" value={vForm.amount} onChange={(e) => setVForm({ ...vForm, amount: e.target.value })} required />
              <input type="date" className="erp-input num" value={vForm.voucherDate} onChange={(e) => setVForm({ ...vForm, voucherDate: e.target.value })} required />
              <input className="erp-input num" placeholder="رقم المرجع / التحويل" value={vForm.referenceNumber} onChange={(e) => setVForm({ ...vForm, referenceNumber: e.target.value })} />
              <input className="erp-input num" placeholder="رقم الشيك (إن وجد)" value={vForm.checkNumber} onChange={(e) => setVForm({ ...vForm, checkNumber: e.target.value })} />
              <input className="erp-input" placeholder="ملاحظات" value={vForm.notes} onChange={(e) => setVForm({ ...vForm, notes: e.target.value })} />
              <div className="sm:col-span-2 lg:col-span-4 flex justify-end">
                <button type="submit" className="erp-btn-primary">
                  <Plus className="h-4 w-4" />
                  <span>ترحيل السند</span>
                </button>
              </div>
            </form>
          )}

          <div className="erp-card flex flex-wrap items-end justify-between gap-3 p-3">
            <div className="flex flex-wrap gap-2">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-muted)]">من تاريخ</label>
                <input type="date" className="erp-input num w-auto" value={filters.fromDate} onChange={(e) => setFilters({ ...filters, fromDate: e.target.value })} />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-muted)]">إلى تاريخ</label>
                <input type="date" className="erp-input num w-auto" value={filters.toDate} onChange={(e) => setFilters({ ...filters, toDate: e.target.value })} />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-muted)]">النوع</label>
                <select className="erp-input w-auto" value={filters.type} onChange={(e) => setFilters({ ...filters, type: e.target.value })}>
                  <option value="">الكل</option>
                  <option value="RECEIPT">قبض</option>
                  <option value="PAYMENT">صرف</option>
                </select>
              </div>
            </div>
            <ExportButtons
              title="سجل سندات القبض والصرف"
              fileName="vouchers"
              columns={[
                { key: "voucherNumber", label: "رقم السند" },
                { key: "typeLabel", label: "النوع" },
                { key: "date", label: "التاريخ" },
                { key: "party", label: "الطرف" },
                { key: "channel", label: "قناة الدفع" },
                { key: "amount", label: "المبلغ" },
                { key: "status", label: "الحالة" },
              ]}
              rows={vouchers.map((v) => ({
                voucherNumber: v.voucherNumber,
                typeLabel: VOUCHER_TYPE_LABELS[v.type],
                date: formatDate(v.voucherDate),
                party: v.party.name,
                channel: v.paymentChannel.name,
                amount: formatMoney(v.amount),
                status: v.status,
              }))}
            />
          </div>

          <div className="erp-card overflow-x-auto">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>رقم السند</th>
                  <th>النوع</th>
                  <th>التاريخ</th>
                  <th>الطرف</th>
                  <th>قناة الدفع</th>
                  <th>المبلغ</th>
                  <th>القيد</th>
                  <th>الحالة</th>
                  <th>إجراء</th>
                </tr>
              </thead>
              <tbody>
                {vouchers.map((v) => (
                  <tr key={v.id}>
                    <td className="num font-medium">{v.voucherNumber}</td>
                    <td>{VOUCHER_TYPE_LABELS[v.type]}</td>
                    <td className="num">{formatDate(v.voucherDate)}</td>
                    <td>{v.party.name}</td>
                    <td>{v.paymentChannel.name}</td>
                    <td className="num font-bold">{formatMoney(v.amount)}</td>
                    <td className="num text-xs">{v.journalEntry?.entryNumber ?? "—"}</td>
                    <td>
                      <span className={`rounded-full px-2 py-0.5 text-xs ${v.status === "POSTED" ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}`}>
                        {v.status === "POSTED" ? "مرحّل" : "ملغى"}
                      </span>
                    </td>
                    <td>
                      {canCancel && v.status === "POSTED" && (
                        <button type="button" onClick={() => setDeletingVoucher(v)} className="erp-btn-secondary py-1 px-2 text-xs text-red-600">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === "channels" && (
        <div className="grid gap-5 lg:grid-cols-3">
          <form onSubmit={submitChannel} className="erp-card p-5 space-y-3 h-fit">
            <h2 className="font-bold">إضافة قناة دفع</h2>
            <input className="erp-input num" placeholder="الكود (CH-INSTA2)" value={cForm.code} onChange={(e) => setCForm({ ...cForm, code: e.target.value })} required />
            <input className="erp-input" placeholder="الاسم (مثال: حساب بنك مصر)" value={cForm.name} onChange={(e) => setCForm({ ...cForm, name: e.target.value })} required />
            <select className="erp-input" value={cForm.type} onChange={(e) => setCForm({ ...cForm, type: e.target.value })}>
              {Object.entries(CHANNEL_TYPE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
            <select className="erp-input" value={cForm.accountId} onChange={(e) => setCForm({ ...cForm, accountId: e.target.value })} required>
              <option value="">اختر الحساب المحاسبي المرتبط</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>{a.code} - {a.name}</option>
              ))}
            </select>
            <button type="submit" className="erp-btn-primary w-full">إضافة القناة</button>
          </form>

          <div className="erp-card lg:col-span-2 overflow-x-auto">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>الكود</th>
                  <th>الاسم</th>
                  <th>النوع</th>
                  <th>الحساب المحاسبي</th>
                  <th>حذف</th>
                </tr>
              </thead>
              <tbody>
                {channels.map((ch) => (
                  <tr key={ch.id}>
                    <td className="num font-medium">{ch.code}</td>
                    <td className="font-semibold">{ch.name}</td>
                    <td>{CHANNEL_TYPE_LABELS[ch.type] ?? ch.type}</td>
                    <td className="text-xs">{ch.account.code} - {ch.account.name}</td>
                    <td>
                      <button type="button" onClick={() => setDeletingChannel(ch)} className="erp-btn-secondary py-1 px-2 text-xs text-red-600">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ProtectedDeleteModal
        open={Boolean(deletingVoucher)}
        title={`إلغاء السند: ${deletingVoucher?.voucherNumber ?? ""}`}
        description="سيتم عكس القيد المحاسبي المرتبط تلقائياً بقيد عكسي (Storno)."
        onClose={() => setDeletingVoucher(null)}
        onConfirm={async (p) => {
          await apiFetch("/api/vouchers", { method: "DELETE", body: JSON.stringify({ id: deletingVoucher!.id, ...p }) });
          toast("تم إلغاء السند وإنشاء القيد العكسي");
          await load();
        }}
      />

      <ProtectedDeleteModal
        open={Boolean(deletingChannel)}
        title={`حذف قناة الدفع: ${deletingChannel?.name ?? ""}`}
        onClose={() => setDeletingChannel(null)}
        onConfirm={async (p) => {
          await apiFetch("/api/payment-channels", { method: "DELETE", body: JSON.stringify({ id: deletingChannel!.id, ...p }) });
          toast("تم حذف قناة الدفع");
          await load();
        }}
      />
    </div>
  );
}
