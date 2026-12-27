"use client";

import { useCallback, useEffect, useState } from "react";
import { Beaker, PaintBucket, Plus, Trash2 } from "lucide-react";
import { useSessionUser } from "@/src/components/AuthProvider";
import { ExportButtons } from "@/src/components/ExportButtons";
import { ProtectedDeleteModal } from "@/src/components/ProtectedDeleteModal";
import { useToast } from "@/src/components/Toast";
import { formatDate, formatMoney, formatQty, MIXING_STATUS_LABELS } from "@/src/lib/format";
import { apiFetch } from "@/src/lib/offline-store";

type Item = { id: string; code: string; name: string; type: string; baseUnit: { symbol: string } };
type Warehouse = { id: string; name: string; branchId: string };
type Formula = {
  id: string;
  code: string;
  name: string;
  baseQuantity: string;
  outputQuantity: string;
  isActive: boolean;
  baseItem: { id: string; name: string; baseUnit: { symbol: string } };
  outputItem: { id: string; name: string; baseUnit: { symbol: string } };
  lines: Array<{ colorantItemId: string; quantityMl: string; colorantItem: { name: string } }>;
};
type Order = {
  id: string;
  orderNumber: string;
  status: string;
  orderDate: string;
  outputQuantity: string;
  actualUnitCost: string;
  actualTotalCost: string;
  formula?: { code: string; name: string; outputItem: { name: string; baseUnit: { symbol: string } } } | null;
  warehouse: { name: string };
  journalEntry?: { entryNumber: string } | null;
};

export default function ColorMixingPage() {
  const { user } = useSessionUser();
  const { toast } = useToast();
  const [formulas, setFormulas] = useState<Formula[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [deletingFormula, setDeletingFormula] = useState<Formula | null>(null);
  const [deletingOrder, setDeletingOrder] = useState<Order | null>(null);

  const canManage = user?.role === "ADMIN" || user?.role === "STOREKEEPER";
  const canSeeCosts = user?.role === "ADMIN" || user?.role === "ACCOUNTANT" || user?.role === "AUDITOR";

  const [orderForm, setOrderForm] = useState({
    warehouseId: "",
    formulaId: "",
    batchMultiplier: "1",
    notes: "",
  });

  const [formulaForm, setFormulaForm] = useState({
    code: "",
    name: "",
    baseItemId: "",
    outputItemId: "",
    baseQuantity: "1",
    outputQuantity: "1",
    lines: [{ colorantItemId: "", quantityMl: "25" }],
  });

  const load = useCallback(async () => {
    try {
      const [fs, os, its, whs] = await Promise.all([
        apiFetch<Formula[]>("/api/color-mixing/formulas"),
        apiFetch<Order[]>("/api/color-mixing/orders"),
        apiFetch<Item[]>("/api/inventory/items"),
        apiFetch<Warehouse[]>("/api/inventory/warehouses"),
      ]);
      setFormulas(fs);
      setOrders(os);
      setItems(its);
      setWarehouses(whs);
      setOrderForm((f) => ({
        ...f,
        warehouseId: f.warehouseId || whs[0]?.id || "",
        formulaId: f.formulaId || fs[0]?.id || "",
      }));
    } catch (err) {
      toast(err instanceof Error ? err.message : "تعذر تحميل بيانات التلوين", "error");
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const baseItems = items.filter((i) => i.type === "PAINT_BASE" || i.type === "RAW_MATERIAL");
  const colorantItems = items.filter((i) => i.type === "COLORANT");
  const outputItems = items.filter((i) => i.type === "CUSTOM_MIXED_PAINT" || i.type === "COMMERCIAL");

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <PaintBucket className="h-6 w-6 text-blue-600" />
            <span>وحدة تلوين الدهانات</span>
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            تركيبات الألوان (بيز + صبغات بالمليلتر)، تنفيذ أوامر التلوين، حساب التكلفة الفعلية للدفعة، والترحيل المحاسبي الآلي
          </p>
        </div>
        <ExportButtons
          title="تقرير أوامر التلوين"
          fileName="color-mixing-orders"
          columns={[
            { key: "orderNumber", label: "رقم الأمر" },
            { key: "date", label: "التاريخ" },
            { key: "formula", label: "التركيبة" },
            { key: "warehouse", label: "المخزن" },
            { key: "qty", label: "الكمية المنتجة" },
            ...(canSeeCosts ? [{ key: "totalCost" as const, label: "التكلفة الفعلية" }] : []),
          ]}
          rows={orders.map((o) => ({
            orderNumber: o.orderNumber,
            date: formatDate(o.orderDate),
            formula: o.formula?.name ?? "—",
            warehouse: o.warehouse.name,
            qty: formatQty(o.outputQuantity),
            totalCost: formatMoney(o.actualTotalCost),
          }))}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {canManage && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const wh = warehouses.find((w) => w.id === orderForm.warehouseId);
                await apiFetch("/api/color-mixing/orders", {
                  method: "POST",
                  body: JSON.stringify({
                    branchId: wh?.branchId ?? "",
                    warehouseId: orderForm.warehouseId,
                    formulaId: orderForm.formulaId,
                    batchMultiplier: orderForm.batchMultiplier,
                    notes: orderForm.notes || null,
                  }),
                });
                toast("تم تنفيذ أمر التلوين وإضافة المنتج للمخزون وترحيل القيد");
                setOrderForm((f) => ({ ...f, batchMultiplier: "1", notes: "" }));
                await load();
              } catch (err) {
                toast(err instanceof Error ? err.message : "فشل تنفيذ أمر التلوين", "error");
              }
            }}
            className="erp-card p-5 space-y-4"
          >
            <h2 className="flex items-center gap-2 font-bold text-lg">
              <Beaker className="h-5 w-5 text-blue-600" />
              <span>تنفيذ أمر تلوين جديد</span>
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium">المخزن (سحب الخامات وإيداع المنتج)</label>
                <select className="erp-input" value={orderForm.warehouseId} onChange={(e) => setOrderForm({ ...orderForm, warehouseId: e.target.value })} required>
                  {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">التركيبة</label>
                <select className="erp-input" value={orderForm.formulaId} onChange={(e) => setOrderForm({ ...orderForm, formulaId: e.target.value })} required>
                  {formulas.filter((f) => f.isActive).map((f) => (
                    <option key={f.id} value={f.id}>{f.code} - {f.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">عدد الدفعات (المضاعف)</label>
                <input type="number" step="0.5" min="0.1" className="erp-input num" value={orderForm.batchMultiplier} onChange={(e) => setOrderForm({ ...orderForm, batchMultiplier: e.target.value })} required />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">ملاحظات</label>
                <input className="erp-input" value={orderForm.notes} onChange={(e) => setOrderForm({ ...orderForm, notes: e.target.value })} placeholder="طلب عميل..." />
              </div>
            </div>
            <button type="submit" className="erp-btn-primary w-full">تنفيذ أمر التلوين</button>
          </form>
        )}

        {canManage && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await apiFetch("/api/color-mixing/formulas", { method: "POST", body: JSON.stringify(formulaForm) });
                toast("تم حفظ تركيبة الألوان بنجاح");
                setFormulaForm({ code: "", name: "", baseItemId: "", outputItemId: "", baseQuantity: "1", outputQuantity: "1", lines: [{ colorantItemId: "", quantityMl: "25" }] });
                await load();
              } catch (err) {
                toast(err instanceof Error ? err.message : "فشل حفظ التركيبة", "error");
              }
            }}
            className="erp-card p-5 space-y-3"
          >
            <h2 className="font-bold text-lg">إضافة تركيبة ألوان جديدة</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <input className="erp-input num" placeholder="كود التركيبة (FRM-02)" value={formulaForm.code} onChange={(e) => setFormulaForm({ ...formulaForm, code: e.target.value })} required />
              <input className="erp-input" placeholder="اسم اللون" value={formulaForm.name} onChange={(e) => setFormulaForm({ ...formulaForm, name: e.target.value })} required />
              <select className="erp-input" value={formulaForm.baseItemId} onChange={(e) => setFormulaForm({ ...formulaForm, baseItemId: e.target.value })} required>
                <option value="">اختر البيز (Base)</option>
                {(baseItems.length ? baseItems : items).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select>
              <select className="erp-input" value={formulaForm.outputItemId} onChange={(e) => setFormulaForm({ ...formulaForm, outputItemId: e.target.value })} required>
                <option value="">اختر المنتج النهائي</option>
                {(outputItems.length ? outputItems : items).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select>
              <input type="number" step="0.01" className="erp-input num" placeholder="كمية البيز" value={formulaForm.baseQuantity} onChange={(e) => setFormulaForm({ ...formulaForm, baseQuantity: e.target.value })} required />
              <input type="number" step="0.01" className="erp-input num" placeholder="كمية الإنتاج" value={formulaForm.outputQuantity} onChange={(e) => setFormulaForm({ ...formulaForm, outputQuantity: e.target.value })} required />
            </div>
            <div className="space-y-2 border-t pt-2">
              <div className="flex items-center justify-between text-xs font-medium">
                <span>الصبغات المطلوبة (بالمل)</span>
                <button
                  type="button"
                  onClick={() => setFormulaForm({ ...formulaForm, lines: [...formulaForm.lines, { colorantItemId: "", quantityMl: "10" }] })}
                  className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>إضافة صبغة</span>
                </button>
              </div>
              {formulaForm.lines.map((l, idx) => (
                <div key={idx} className="flex gap-2">
                  <select
                    className="erp-input flex-1"
                    value={l.colorantItemId}
                    onChange={(e) => {
                      const next = [...formulaForm.lines];
                      next[idx] = { ...next[idx], colorantItemId: e.target.value };
                      setFormulaForm({ ...formulaForm, lines: next });
                    }}
                    required
                  >
                    <option value="">اختر الصبغة</option>
                    {(colorantItems.length ? colorantItems : items).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    className="erp-input num w-28"
                    placeholder="مل"
                    value={l.quantityMl}
                    onChange={(e) => {
                      const next = [...formulaForm.lines];
                      next[idx] = { ...next[idx], quantityMl: e.target.value };
                      setFormulaForm({ ...formulaForm, lines: next });
                    }}
                    required
                  />
                  {formulaForm.lines.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setFormulaForm({ ...formulaForm, lines: formulaForm.lines.filter((_, i) => i !== idx) })}
                      className="erp-btn-secondary text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <button type="submit" className="erp-btn-primary w-full">حفظ التركيبة</button>
          </form>
        )}
      </div>

      <div className="erp-card overflow-x-auto">
        <div className="border-b px-4 py-3 font-bold">التركيبات المسجلة</div>
        <table className="erp-table">
          <thead>
            <tr>
              <th>الكود</th>
              <th>الاسم</th>
              <th>البيز</th>
              <th>الصبغات (مل)</th>
              <th>المنتج النهائي</th>
              <th>حذف</th>
            </tr>
          </thead>
          <tbody>
            {formulas.map((f) => (
              <tr key={f.id}>
                <td className="num font-semibold">{f.code}</td>
                <td className="font-medium">{f.name}</td>
                <td>{f.baseItem.name} ({formatQty(f.baseQuantity)})</td>
                <td className="text-xs">
                  {f.lines.map((l) => `${l.colorantItem.name}: ${formatQty(l.quantityMl)} مل`).join("، ")}
                </td>
                <td>{f.outputItem.name} ({formatQty(f.outputQuantity)})</td>
                <td>
                  {canManage && (
                    <button type="button" onClick={() => setDeletingFormula(f)} className="erp-btn-secondary py-1 px-2 text-xs text-red-600">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="erp-card overflow-x-auto">
        <div className="border-b px-4 py-3 font-bold">أرشيف أوامر التلوين</div>
        <table className="erp-table">
          <thead>
            <tr>
              <th>رقم الأمر</th>
              <th>التاريخ</th>
              <th>التركيبة</th>
              <th>المخزن</th>
              <th>الكمية المنتجة</th>
              {canSeeCosts && <th>تكلفة الوحدة</th>}
              {canSeeCosts && <th>التكلفة الإجمالية</th>}
              <th>الحالة</th>
              <th>إلغاء</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id}>
                <td className="num font-semibold">{o.orderNumber}</td>
                <td className="num">{formatDate(o.orderDate)}</td>
                <td>{o.formula?.name ?? "—"}</td>
                <td>{o.warehouse.name}</td>
                <td className="num">{formatQty(o.outputQuantity)} {o.formula?.outputItem.baseUnit.symbol ?? ""}</td>
                {canSeeCosts && <td className="num">{formatMoney(o.actualUnitCost)}</td>}
                {canSeeCosts && <td className="num font-bold">{formatMoney(o.actualTotalCost)}</td>}
                <td>
                  <span className={`rounded-full px-2 py-0.5 text-xs ${o.status === "COMPLETED" ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}`}>
                    {MIXING_STATUS_LABELS[o.status] ?? o.status}
                  </span>
                </td>
                <td>
                  {canManage && o.status === "COMPLETED" && (
                    <button type="button" onClick={() => setDeletingOrder(o)} className="erp-btn-secondary py-1 px-2 text-xs text-red-600">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {orders.length === 0 && (
              <tr><td colSpan={9} className="py-8 text-center text-[var(--text-muted)]">لا توجد أوامر تلوين منفذة بعد</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <ProtectedDeleteModal
        open={Boolean(deletingFormula)}
        title={`حذف التركيبة: ${deletingFormula?.name ?? ""}`}
        onClose={() => setDeletingFormula(null)}
        onConfirm={async (p) => {
          await apiFetch("/api/color-mixing/formulas", { method: "DELETE", body: JSON.stringify({ id: deletingFormula!.id, ...p }) });
          toast("تم حذف / إيقاف التركيبة");
          await load();
        }}
      />

      <ProtectedDeleteModal
        open={Boolean(deletingOrder)}
        title={`إلغاء أمر التلوين: ${deletingOrder?.orderNumber ?? ""}`}
        description="سيتم رد الخامات المستهلكة وسحب المنتج النهائي وعكس القيد المحاسبي."
        onClose={() => setDeletingOrder(null)}
        onConfirm={async (p) => {
          await apiFetch("/api/color-mixing/orders", { method: "DELETE", body: JSON.stringify({ id: deletingOrder!.id, ...p }) });
          toast("تم إلغاء أمر التلوين وعكس حركاته");
          await load();
        }}
      />
    </div>
  );
}
