"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeftRight, ClipboardCheck, History, Package, Plus, Trash2, Warehouse } from "lucide-react";
import { useSessionUser } from "@/src/components/AuthProvider";
import { BarcodeSearchInput } from "@/src/components/BarcodeSearchInput";
import { ExportButtons } from "@/src/components/ExportButtons";
import { ProtectedDeleteModal } from "@/src/components/ProtectedDeleteModal";
import { useToast } from "@/src/components/Toast";
import {
  formatDateTime,
  formatMoney,
  formatQty,
  ITEM_TYPE_LABELS,
  MOVEMENT_TYPE_LABELS,
  WAREHOUSE_TYPE_LABELS,
} from "@/src/lib/format";
import { apiFetch } from "@/src/lib/offline-store";

type WarehouseRow = { id: string; code: string; name: string; type: string; address: string | null; branchId: string; branch: { name: string } };
type Unit = { id: string; code: string; name: string; symbol: string };
type Branch = { id: string; name: string };
type Category = { id: string; name: string };
type ItemRow = {
  id: string;
  code: string;
  barcode: string | null;
  name: string;
  type: string;
  isActive: boolean;
  category?: { id: string; name: string } | null;
  baseUnit: Unit;
  itemUnits: Array<{ unitId: string; barcode: string | null; conversionFactor: string; unit: Unit }>;
  prices: Array<{ unitPrice: string; priceList: { tier: string } }>;
  inventoryValuations: Array<{ warehouseId: string; quantityOnHand: string; weightedAverageCost: string; inventoryValue: string; warehouse: { name: string; code: string } }>;
};
type MovementRow = {
  id: string;
  movementNumber: string;
  movementType: string;
  movementDate: string;
  quantity: string;
  unitCost: string;
  totalCost: string;
  reason: string | null;
  item: { code: string; name: string; baseUnit: { symbol: string } };
  sourceWarehouse?: { name: string } | null;
  destinationWarehouse?: { name: string } | null;
};

type Tab = "items" | "warehouses" | "transfer" | "adjust" | "movements";

export default function InventoryPage() {
  const { user } = useSessionUser();
  const { toast } = useToast();
  const [tab, setTab] = useState<Tab>("items");
  const [items, setItems] = useState<ItemRow[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseRow[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [movements, setMovements] = useState<MovementRow[]>([]);
  const [deletingItem, setDeletingItem] = useState<ItemRow | null>(null);
  const [deletingWh, setDeletingWh] = useState<WarehouseRow | null>(null);
  const [showItemForm, setShowItemForm] = useState(false);

  const canManage = user?.role === "ADMIN" || user?.role === "STOREKEEPER";
  const canSeeCosts = user?.role === "ADMIN" || user?.role === "ACCOUNTANT" || user?.role === "AUDITOR";

  const [itemForm, setItemForm] = useState({
    code: "",
    barcode: "",
    name: "",
    categoryId: "",
    baseUnitId: "",
    type: "COMMERCIAL",
    retailPrice: "",
    openingWhId: "",
    openingQty: "",
    openingCost: "",
  });

  const [whForm, setWhForm] = useState({ branchId: "", code: "", name: "", type: "MAIN_WAREHOUSE", address: "" });
  const [trForm, setTrForm] = useState({ sourceWarehouseId: "", destinationWarehouseId: "", itemId: "", quantity: "", reason: "" });
  const [adjForm, setAdjForm] = useState({ warehouseId: "", itemId: "", actualQuantityBase: "", unitCost: "", reason: "" });

  const load = useCallback(async () => {
    try {
      const [its, whs, uns, brs, cats] = await Promise.all([
        apiFetch<ItemRow[]>("/api/inventory/items"),
        apiFetch<WarehouseRow[]>("/api/inventory/warehouses"),
        apiFetch<Unit[]>("/api/settings/units"),
        apiFetch<Branch[]>("/api/settings/branches"),
        apiFetch<Category[]>("/api/settings/categories"),
      ]);
      setItems(its);
      setWarehouses(whs);
      setUnits(uns);
      setBranches(brs);
      setCategories(cats);
      setItemForm((f) => ({ ...f, baseUnitId: f.baseUnitId || uns[0]?.id || "", openingWhId: f.openingWhId || whs[0]?.id || "" }));
      setWhForm((f) => ({ ...f, branchId: f.branchId || brs[0]?.id || "" }));
      setTrForm((f) => ({ ...f, sourceWarehouseId: f.sourceWarehouseId || whs[0]?.id || "", destinationWarehouseId: f.destinationWarehouseId || whs[1]?.id || whs[0]?.id || "", itemId: f.itemId || its[0]?.id || "" }));
      setAdjForm((f) => ({ ...f, warehouseId: f.warehouseId || whs[0]?.id || "", itemId: f.itemId || its[0]?.id || "" }));
      if (tab === "movements") {
        setMovements(await apiFetch<MovementRow[]>("/api/inventory/movements"));
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : "تعذر تحميل بيانات المخازن", "error");
    }
  }, [tab, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  async function submitItem(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch("/api/inventory/items", {
        method: "POST",
        body: JSON.stringify({
          code: itemForm.code,
          barcode: itemForm.barcode || null,
          name: itemForm.name,
          categoryId: itemForm.categoryId || null,
          baseUnitId: itemForm.baseUnitId,
          type: itemForm.type,
          retailPrice: itemForm.retailPrice || undefined,
          openingStock:
            itemForm.openingQty && Number(itemForm.openingQty) > 0
              ? {
                  warehouseId: itemForm.openingWhId,
                  quantity: itemForm.openingQty,
                  unitCost: itemForm.openingCost || "0",
                }
              : undefined,
        }),
      });
      toast("تمت إضافة الصنف بنجاح");
      setShowItemForm(false);
      setItemForm((f) => ({ ...f, code: "", barcode: "", name: "", retailPrice: "", openingQty: "", openingCost: "" }));
      await load();
    } catch (err) {
      toast(err instanceof Error ? err.message : "فشل إضافة الصنف", "error");
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <Package className="h-6 w-6 text-blue-600" />
            <span>المخازن والأصناف والباركود</span>
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            إدارة المخازن المتعددة، تكويد الأصناف والباركود، التحويلات المخزنية، والجرد بمتوسط التكلفة (WAC)
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setTab("items")} className={tab === "items" ? "erp-btn-primary" : "erp-btn-secondary"}>الأصناف</button>
          <button type="button" onClick={() => setTab("warehouses")} className={tab === "warehouses" ? "erp-btn-primary" : "erp-btn-secondary"}>المخازن</button>
          {canManage && <button type="button" onClick={() => setTab("transfer")} className={tab === "transfer" ? "erp-btn-primary" : "erp-btn-secondary"}>تحويل مخزني</button>}
          {canManage && <button type="button" onClick={() => setTab("adjust")} className={tab === "adjust" ? "erp-btn-primary" : "erp-btn-secondary"}>تسوية جرد</button>}
          <button type="button" onClick={() => setTab("movements")} className={tab === "movements" ? "erp-btn-primary" : "erp-btn-secondary"}>سجل الحركات</button>
        </div>
      </div>

      {tab === "items" && (
        <div className="space-y-4">
          <div className="erp-card flex flex-wrap items-center justify-between gap-3 p-3">
            <BarcodeSearchInput
              items={items}
              className="flex-1 min-w-[260px]"
              onSelect={(it) => toast(`تم العثور على: ${it.name} (${it.code})`, "info")}
            />
            <div className="flex flex-wrap gap-2">
              <ExportButtons
                title="قائمة الأصناف والأرصدة"
                fileName="items-inventory"
                columns={[
                  { key: "code", label: "الكود" },
                  { key: "barcode", label: "الباركود" },
                  { key: "name", label: "الصنف" },
                  { key: "typeLabel", label: "النوع" },
                  { key: "unit", label: "الوحدة" },
                  { key: "totalQty", label: "إجمالي الرصيد" },
                  ...(canSeeCosts ? [{ key: "wac" as const, label: "متوسط التكلفة" }] : []),
                ]}
                rows={items.map((it) => {
                  const qtySum = it.inventoryValuations.reduce((s, v) => s + Number(v.quantityOnHand), 0);
                  const avg = it.inventoryValuations[0]?.weightedAverageCost ?? "0";
                  return {
                    code: it.code,
                    barcode: it.barcode ?? "—",
                    name: it.name,
                    typeLabel: ITEM_TYPE_LABELS[it.type] ?? it.type,
                    unit: it.baseUnit.symbol,
                    totalQty: formatQty(qtySum),
                    wac: formatMoney(avg),
                  };
                })}
              />
              {canManage && (
                <button type="button" onClick={() => setShowItemForm((v) => !v)} className="erp-btn-primary">
                  <Plus className="h-4 w-4" />
                  <span>صنف جديد</span>
                </button>
              )}
            </div>
          </div>

          {showItemForm && (
            <form onSubmit={submitItem} className="erp-card grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-4">
              <h2 className="sm:col-span-2 lg:col-span-4 font-bold">إضافة صنف جديد</h2>
              <input className="erp-input num" placeholder="كود الصنف (PAINT-01)" value={itemForm.code} onChange={(e) => setItemForm({ ...itemForm, code: e.target.value })} required />
              <input className="erp-input num" placeholder="الباركود (اختياري)" value={itemForm.barcode} onChange={(e) => setItemForm({ ...itemForm, barcode: e.target.value })} />
              <input className="erp-input sm:col-span-2" placeholder="اسم الصنف" value={itemForm.name} onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })} required />
              <select className="erp-input" value={itemForm.type} onChange={(e) => setItemForm({ ...itemForm, type: e.target.value })}>
                {Object.entries(ITEM_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <select className="erp-input" value={itemForm.baseUnitId} onChange={(e) => setItemForm({ ...itemForm, baseUnitId: e.target.value })} required>
                {units.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.symbol})</option>)}
              </select>
              <select className="erp-input" value={itemForm.categoryId} onChange={(e) => setItemForm({ ...itemForm, categoryId: e.target.value })}>
                <option value="">— التصنيف —</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <input type="number" step="0.01" className="erp-input num" placeholder="سعر البيع القطاعي" value={itemForm.retailPrice} onChange={(e) => setItemForm({ ...itemForm, retailPrice: e.target.value })} />
              <div className="sm:col-span-2 lg:col-span-4 border-t pt-3 grid gap-3 sm:grid-cols-3">
                <select className="erp-input" value={itemForm.openingWhId} onChange={(e) => setItemForm({ ...itemForm, openingWhId: e.target.value })}>
                  {warehouses.map((w) => <option key={w.id} value={w.id}>مخزن الرصيد الافتتاحي: {w.name}</option>)}
                </select>
                <input type="number" step="0.0001" className="erp-input num" placeholder="كمية افتتاحية (اختياري)" value={itemForm.openingQty} onChange={(e) => setItemForm({ ...itemForm, openingQty: e.target.value })} />
                <input type="number" step="0.01" className="erp-input num" placeholder="تكلفة الوحدة الافتتاحية" value={itemForm.openingCost} onChange={(e) => setItemForm({ ...itemForm, openingCost: e.target.value })} />
              </div>
              <div className="sm:col-span-2 lg:col-span-4 flex justify-end gap-2">
                <button type="button" onClick={() => setShowItemForm(false)} className="erp-btn-secondary">إلغاء</button>
                <button type="submit" className="erp-btn-primary">حفظ الصنف</button>
              </div>
            </form>
          )}

          <div className="erp-card overflow-x-auto">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>الكود</th>
                  <th>الباركود</th>
                  <th>اسم الصنف</th>
                  <th>النوع</th>
                  <th>الوحدة</th>
                  <th>سعر البيع</th>
                  <th>الأرصدة بالمخازن</th>
                  {canSeeCosts && <th>متوسط التكلفة</th>}
                  <th>حذف</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it) => {
                  const retail = it.prices.find((p) => p.priceList.tier === "RETAIL")?.unitPrice;
                  const wac = it.inventoryValuations[0]?.weightedAverageCost ?? "0";
                  return (
                    <tr key={it.id}>
                      <td className="num font-semibold">{it.code}</td>
                      <td className="num text-xs text-[var(--text-muted)]">{it.barcode ?? "—"}</td>
                      <td className="font-medium">{it.name}</td>
                      <td className="text-xs">{ITEM_TYPE_LABELS[it.type] ?? it.type}</td>
                      <td>{it.baseUnit.symbol}</td>
                      <td className="num">{retail ? formatMoney(retail) : "—"}</td>
                      <td className="text-xs">
                        {it.inventoryValuations.length > 0
                          ? it.inventoryValuations.map((v) => (
                              <div key={v.warehouseId}>
                                {v.warehouse.name}: <strong className="num">{formatQty(v.quantityOnHand)}</strong>
                              </div>
                            ))
                          : "0"}
                      </td>
                      {canSeeCosts && <td className="num">{formatMoney(wac)}</td>}
                      <td>
                        {canManage && (
                          <button type="button" onClick={() => setDeletingItem(it)} className="erp-btn-secondary py-1 px-2 text-xs text-red-600">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "warehouses" && (
        <div className="grid gap-5 lg:grid-cols-3">
          {canManage && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiFetch("/api/inventory/warehouses", { method: "POST", body: JSON.stringify(whForm) });
                  setWhForm((f) => ({ ...f, code: "", name: "", address: "" }));
                  toast("تمت إضافة المخزن بنجاح");
                  await load();
                } catch (err) {
                  toast(err instanceof Error ? err.message : "فشل الإضافة", "error");
                }
              }}
              className="erp-card p-5 space-y-3 h-fit"
            >
              <h2 className="flex items-center gap-2 font-bold"><Warehouse className="h-4 w-4" /><span>إضافة مخزن</span></h2>
              <select className="erp-input" value={whForm.branchId} onChange={(e) => setWhForm({ ...whForm, branchId: e.target.value })} required>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <input className="erp-input num" placeholder="كود المخزن (WH-04)" value={whForm.code} onChange={(e) => setWhForm({ ...whForm, code: e.target.value })} required />
              <input className="erp-input" placeholder="اسم المخزن" value={whForm.name} onChange={(e) => setWhForm({ ...whForm, name: e.target.value })} required />
              <select className="erp-input" value={whForm.type} onChange={(e) => setWhForm({ ...whForm, type: e.target.value })}>
                {Object.entries(WAREHOUSE_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <input className="erp-input" placeholder="العنوان" value={whForm.address} onChange={(e) => setWhForm({ ...whForm, address: e.target.value })} />
              <button type="submit" className="erp-btn-primary w-full">حفظ المخزن</button>
            </form>
          )}
          <div className="erp-card lg:col-span-2 overflow-x-auto">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>الكود</th>
                  <th>الاسم</th>
                  <th>النوع</th>
                  <th>الفرع</th>
                  <th>حذف</th>
                </tr>
              </thead>
              <tbody>
                {warehouses.map((w) => (
                  <tr key={w.id}>
                    <td className="num font-semibold">{w.code}</td>
                    <td className="font-medium">{w.name}</td>
                    <td>{WAREHOUSE_TYPE_LABELS[w.type] ?? w.type}</td>
                    <td>{w.branch.name}</td>
                    <td>
                      {canManage && (
                        <button type="button" onClick={() => setDeletingWh(w)} className="erp-btn-secondary py-1 px-2 text-xs text-red-600">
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

      {tab === "transfer" && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await apiFetch("/api/inventory/transfer", { method: "POST", body: JSON.stringify(trForm) });
              toast("تم تنفيذ التحويل المخزني بنجاح");
              setTrForm((f) => ({ ...f, quantity: "", reason: "" }));
              await load();
            } catch (err) {
              toast(err instanceof Error ? err.message : "فشل التحويل", "error");
            }
          }}
          className="erp-card max-w-2xl p-6 space-y-4"
        >
          <h2 className="flex items-center gap-2 text-lg font-bold"><ArrowLeftRight className="h-5 w-5 text-blue-600" /><span>تحويل بين المخازن</span></h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">من مخزن</label>
              <select className="erp-input" value={trForm.sourceWarehouseId} onChange={(e) => setTrForm({ ...trForm, sourceWarehouseId: e.target.value })}>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">إلى مخزن</label>
              <select className="erp-input" value={trForm.destinationWarehouseId} onChange={(e) => setTrForm({ ...trForm, destinationWarehouseId: e.target.value })}>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium">الصنف</label>
              <select className="erp-input" value={trForm.itemId} onChange={(e) => setTrForm({ ...trForm, itemId: e.target.value })}>
                {items.map((it) => <option key={it.id} value={it.id}>{it.code} - {it.name} ({it.baseUnit.symbol})</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">الكمية (بالوحدة الأساسية)</label>
              <input type="number" step="0.0001" className="erp-input num" value={trForm.quantity} onChange={(e) => setTrForm({ ...trForm, quantity: e.target.value })} required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">سبب التحويل</label>
              <input className="erp-input" placeholder="تغذية المعرض..." value={trForm.reason} onChange={(e) => setTrForm({ ...trForm, reason: e.target.value })} required />
            </div>
          </div>
          <button type="submit" className="erp-btn-primary">تنفيذ التحويل</button>
        </form>
      )}

      {tab === "adjust" && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await apiFetch("/api/inventory/adjust", { method: "POST", body: JSON.stringify(adjForm) });
              toast("تمت تسوية الجرد وترحيل القيد المحاسبي");
              setAdjForm((f) => ({ ...f, actualQuantityBase: "", unitCost: "", reason: "" }));
              await load();
            } catch (err) {
              toast(err instanceof Error ? err.message : "فشلت التسوية", "error");
            }
          }}
          className="erp-card max-w-2xl p-6 space-y-4"
        >
          <h2 className="flex items-center gap-2 text-lg font-bold"><ClipboardCheck className="h-5 w-5 text-emerald-600" /><span>جرد وتسوية مخزنية</span></h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">المخزن</label>
              <select className="erp-input" value={adjForm.warehouseId} onChange={(e) => setAdjForm({ ...adjForm, warehouseId: e.target.value })}>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">الصنف</label>
              <select className="erp-input" value={adjForm.itemId} onChange={(e) => setAdjForm({ ...adjForm, itemId: e.target.value })}>
                {items.map((it) => <option key={it.id} value={it.id}>{it.code} - {it.name}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">الكمية الفعلية بعد الجرد</label>
              <input type="number" step="0.0001" className="erp-input num" value={adjForm.actualQuantityBase} onChange={(e) => setAdjForm({ ...adjForm, actualQuantityBase: e.target.value })} required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">تكلفة الوحدة (في حالة الزيادة)</label>
              <input type="number" step="0.01" className="erp-input num" value={adjForm.unitCost} onChange={(e) => setAdjForm({ ...adjForm, unitCost: e.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium">سبب التسوية</label>
              <input className="erp-input" placeholder="نتيجة الجرد الدوري..." value={adjForm.reason} onChange={(e) => setAdjForm({ ...adjForm, reason: e.target.value })} required />
            </div>
          </div>
          <button type="submit" className="erp-btn-primary">اعتماد تسوية الجرد</button>
        </form>
      )}

      {tab === "movements" && (
        <div className="erp-card overflow-x-auto">
          <div className="flex items-center justify-between border-b p-3">
            <div className="flex items-center gap-2 font-bold"><History className="h-4 w-4" /><span>سجل حركات المخزون</span></div>
          </div>
          <table className="erp-table">
            <thead>
              <tr>
                <th>رقم الحركة</th>
                <th>التاريخ</th>
                <th>النوع</th>
                <th>الصنف</th>
                <th>من</th>
                <th>إلى</th>
                <th>الكمية</th>
                {canSeeCosts && <th>التكلفة</th>}
                <th>السبب</th>
              </tr>
            </thead>
            <tbody>
              {movements.map((m) => (
                <tr key={m.id}>
                  <td className="num text-xs font-medium">{m.movementNumber}</td>
                  <td className="num text-xs">{formatDateTime(m.movementDate)}</td>
                  <td>{MOVEMENT_TYPE_LABELS[m.movementType] ?? m.movementType}</td>
                  <td>{m.item.name}</td>
                  <td>{m.sourceWarehouse?.name ?? "—"}</td>
                  <td>{m.destinationWarehouse?.name ?? "—"}</td>
                  <td className="num font-semibold">{formatQty(m.quantity)} {m.item.baseUnit.symbol}</td>
                  {canSeeCosts && <td className="num">{formatMoney(m.totalCost)}</td>}
                  <td className="text-xs text-[var(--text-muted)]">{m.reason ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ProtectedDeleteModal
        open={Boolean(deletingItem)}
        title={`حذف / إيقاف الصنف: ${deletingItem?.name ?? ""}`}
        onClose={() => setDeletingItem(null)}
        onConfirm={async (p) => {
          await apiFetch("/api/inventory/items", { method: "DELETE", body: JSON.stringify({ id: deletingItem!.id, ...p }) });
          toast("تم حذف أو تعطيل الصنف");
          await load();
        }}
      />

      <ProtectedDeleteModal
        open={Boolean(deletingWh)}
        title={`حذف المخزن: ${deletingWh?.name ?? ""}`}
        onClose={() => setDeletingWh(null)}
        onConfirm={async (p) => {
          await apiFetch("/api/inventory/warehouses", { method: "DELETE", body: JSON.stringify({ id: deletingWh!.id, ...p }) });
          toast("تم حذف المخزن");
          await load();
        }}
      />
    </div>
  );
}
