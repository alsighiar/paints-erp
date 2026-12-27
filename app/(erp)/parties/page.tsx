"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, Search, Trash2, Users } from "lucide-react";
import { useSessionUser } from "@/src/components/AuthProvider";
import { ExportButtons } from "@/src/components/ExportButtons";
import { ProtectedDeleteModal } from "@/src/components/ProtectedDeleteModal";
import { useToast } from "@/src/components/Toast";
import { formatMoney, PARTY_TYPE_LABELS } from "@/src/lib/format";
import { apiFetch } from "@/src/lib/offline-store";

type Party = {
  id: string;
  code: string;
  name: string;
  type: "CUSTOMER" | "SUPPLIER" | "BOTH";
  phone: string | null;
  email: string | null;
  address: string | null;
  taxNumber: string | null;
  creditLimit: string;
  openingBalance: string;
  currentBalance: string;
  defaultPriceTier: "RETAIL" | "WHOLESALE" | "CONTRACTOR";
  isActive: boolean;
};

export default function PartiesPage() {
  const { user } = useSessionUser();
  const { toast } = useToast();
  const [parties, setParties] = useState<Party[]>([]);
  const [search, setSearch] = useState("");
  const [filterType, setFilterType] = useState("");
  const [editing, setEditing] = useState<Party | null>(null);
  const [deleting, setDeleting] = useState<Party | null>(null);
  const [showForm, setShowForm] = useState(false);

  const [form, setForm] = useState({
    code: "",
    name: "",
    type: "CUSTOMER" as "CUSTOMER" | "SUPPLIER" | "BOTH",
    phone: "",
    address: "",
    taxNumber: "",
    creditLimit: "0",
    openingBalance: "0",
    defaultPriceTier: "RETAIL" as "RETAIL" | "WHOLESALE" | "CONTRACTOR",
  });

  const canManage = user?.role === "ADMIN" || user?.role === "ACCOUNTANT" || user?.role === "CASHIER";
  const canDelete = user?.role === "ADMIN" || user?.role === "ACCOUNTANT";

  const load = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (filterType) qs.set("type", filterType);
      if (search.trim()) qs.set("search", search.trim());
      const rows = await apiFetch<Party[]>(`/api/parties?${qs.toString()}`);
      setParties(rows);
    } catch (err) {
      toast(err instanceof Error ? err.message : "تعذر تحميل الأطراف", "error");
    }
  }, [filterType, search, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (editing) {
        await apiFetch("/api/parties", {
          method: "PATCH",
          body: JSON.stringify({ id: editing.id, ...form }),
        });
        toast("تم تحديث البيانات بنجاح");
      } else {
        await apiFetch("/api/parties", { method: "POST", body: JSON.stringify(form) });
        toast("تمت إضافة العميل / المورد بنجاح");
      }
      setShowForm(false);
      setEditing(null);
      setForm({
        code: "",
        name: "",
        type: "CUSTOMER",
        phone: "",
        address: "",
        taxNumber: "",
        creditLimit: "0",
        openingBalance: "0",
        defaultPriceTier: "RETAIL",
      });
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "فشل الحفظ", "error");
    }
  }

  async function handleDelete(payload: { deletePassword: string; reason: string }) {
    if (!deleting) return;
    await apiFetch("/api/parties", {
      method: "DELETE",
      body: JSON.stringify({ id: deleting.id, ...payload }),
    });
    toast("تم حذف / إيقاف الطرف");
    await load();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <Users className="h-6 w-6 text-blue-600" />
            <span>العملاء والموردون</span>
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            دليل موحد للعملاء والموردين مع حدود الائتمان والأرصدة الحالية
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ExportButtons
            title="دليل العملاء والموردين"
            fileName="parties"
            columns={[
              { key: "code", label: "الكود" },
              { key: "name", label: "الاسم" },
              { key: "typeLabel", label: "النوع" },
              { key: "phone", label: "الهاتف" },
              { key: "creditLimit", label: "حد الائتمان" },
              { key: "openingBalance", label: "الرصيد الافتتاحي" },
              { key: "currentBalance", label: "الرصيد الحالي" },
            ]}
            rows={parties.map((p) => ({
              code: p.code,
              name: p.name,
              typeLabel: PARTY_TYPE_LABELS[p.type],
              phone: p.phone ?? "—",
              creditLimit: formatMoney(p.creditLimit),
              openingBalance: formatMoney(p.openingBalance),
              currentBalance: formatMoney(p.currentBalance),
            }))}
          />
          {canManage && (
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setShowForm((v) => !v);
              }}
              className="erp-btn-primary"
            >
              <Plus className="h-4 w-4" />
              <span>إضافة طرف جديد</span>
            </button>
          )}
        </div>
      </div>

      {showForm && (
        <form onSubmit={handleSubmit} className="erp-card grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
          <h2 className="sm:col-span-2 lg:col-span-4 font-bold">
            {editing ? `تعديل: ${editing.name}` : "بيانات العميل / المورد الجديد"}
          </h2>
          <div>
            <label className="mb-1 block text-xs font-medium">الكود</label>
            <input className="erp-input num" placeholder="CUST-003" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} disabled={Boolean(editing)} required />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">الاسم</label>
            <input className="erp-input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">النوع</label>
            <select className="erp-input" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as Party["type"] })}>
              <option value="CUSTOMER">عميل</option>
              <option value="SUPPLIER">مورد</option>
              <option value="BOTH">عميل ومورد</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">فئة السعر الافتراضية</label>
            <select className="erp-input" value={form.defaultPriceTier} onChange={(e) => setForm({ ...form, defaultPriceTier: e.target.value as Party["defaultPriceTier"] })}>
              <option value="RETAIL">قطاعي</option>
              <option value="WHOLESALE">جملة</option>
              <option value="CONTRACTOR">مقاولين</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">الهاتف</label>
            <input className="erp-input num" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">حد الائتمان</label>
            <input type="number" step="0.01" className="erp-input num" value={form.creditLimit} onChange={(e) => setForm({ ...form, creditLimit: e.target.value })} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">الرصيد الافتتاحي</label>
            <input type="number" step="0.01" className="erp-input num" value={form.openingBalance} onChange={(e) => setForm({ ...form, openingBalance: e.target.value })} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium">العنوان</label>
            <input className="erp-input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </div>
          <div className="sm:col-span-2 lg:col-span-4 flex justify-end gap-2">
            <button type="button" onClick={() => setShowForm(false)} className="erp-btn-secondary">إلغاء</button>
            <button type="submit" className="erp-btn-primary">حفظ</button>
          </div>
        </form>
      )}

      <div className="erp-card flex flex-wrap gap-3 p-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
          <input className="erp-input pr-9" placeholder="بحث بالاسم أو الكود أو الهاتف..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select className="erp-input w-auto min-w-[150px]" value={filterType} onChange={(e) => setFilterType(e.target.value)}>
          <option value="">الكل</option>
          <option value="CUSTOMER">العملاء</option>
          <option value="SUPPLIER">الموردون</option>
          <option value="BOTH">عميل ومورد</option>
        </select>
      </div>

      <div className="erp-card overflow-x-auto">
        <table className="erp-table">
          <thead>
            <tr>
              <th>الكود</th>
              <th>الاسم</th>
              <th>النوع</th>
              <th>الهاتف</th>
              <th>حد الائتمان</th>
              <th>الرصيد الافتتاحي</th>
              <th>الرصيد الحالي</th>
              <th>إجراءات</th>
            </tr>
          </thead>
          <tbody>
            {parties.map((p) => (
              <tr key={p.id}>
                <td className="num font-medium">{p.code}</td>
                <td className="font-semibold">{p.name}</td>
                <td>{PARTY_TYPE_LABELS[p.type]}</td>
                <td className="num">{p.phone ?? "—"}</td>
                <td className="num">{formatMoney(p.creditLimit)}</td>
                <td className="num">{formatMoney(p.openingBalance)}</td>
                <td className="num font-bold">{formatMoney(p.currentBalance)}</td>
                <td className="flex gap-1.5">
                  {canDelete && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(p);
                          setForm({
                            code: p.code,
                            name: p.name,
                            type: p.type,
                            phone: p.phone ?? "",
                            address: p.address ?? "",
                            taxNumber: p.taxNumber ?? "",
                            creditLimit: p.creditLimit,
                            openingBalance: p.openingBalance,
                            defaultPriceTier: p.defaultPriceTier,
                          });
                          setShowForm(true);
                        }}
                        className="erp-btn-secondary py-1 px-2 text-xs"
                      >
                        تعديل
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleting(p)}
                        className="erp-btn-secondary py-1 px-2 text-xs text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ProtectedDeleteModal
        open={Boolean(deleting)}
        title={`حذف الطرف: ${deleting?.name ?? ""}`}
        onClose={() => setDeleting(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}
