import Decimal from "decimal.js";

export function formatMoney(
  value: string | number | Decimal | null | undefined,
  decimals = 2,
): string {
  if (value === null || value === undefined || value === "") return "0.00";
  try {
    const d = new Decimal(value);
    const fixed = d.toFixed(decimals);
    const [intPart, fracPart] = fixed.split(".");
    const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return fracPart !== undefined ? `${formattedInt}.${fracPart}` : formattedInt;
  } catch {
    return "0.00";
  }
}

export function formatQty(
  value: string | number | Decimal | null | undefined,
  maxDecimals = 4,
): string {
  if (value === null || value === undefined || value === "") return "0";
  try {
    const d = new Decimal(value);
    return d.toDecimalPlaces(maxDecimals).toString();
  } catch {
    return "0";
  }
}

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  return d.toISOString().slice(0, 10);
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("ar-EG", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function startOfMonthISO(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
}

export const ROLE_LABELS: Record<string, string> = {
  ADMIN: "مدير النظام",
  ACCOUNTANT: "محاسب",
  CASHIER: "أمين صندوق / كاشير",
  STOREKEEPER: "أمين مخزن",
  AUDITOR: "مراجع (قراءة فقط)",
};

export const INVOICE_TYPE_LABELS: Record<string, string> = {
  SALES: "مبيعات",
  PURCHASE: "مشتريات",
  SALES_RETURN: "مرتجع مبيعات",
  PURCHASE_RETURN: "مرتجع مشتريات",
};

export const INVOICE_STATUS_LABELS: Record<string, string> = {
  DRAFT: "مسودة",
  POSTED: "مرحّلة",
  CANCELLED: "ملغاة",
  REVERSED: "معكوسة",
};

export const PAYMENT_TERMS_LABELS: Record<string, string> = {
  CASH: "نقدي",
  CREDIT: "آجل",
  PARTIAL: "جزئي",
};

export const VOUCHER_TYPE_LABELS: Record<string, string> = {
  RECEIPT: "سند قبض",
  PAYMENT: "سند صرف",
};

export const CHANNEL_TYPE_LABELS: Record<string, string> = {
  CASH: "خزينة نقدية",
  BANK: "حساب بنكي",
  MOBILE_WALLET: "محفظة إلكترونية (فودافون كاش)",
  INSTANT_TRANSFER: "تحويل فوري (إنستا باي)",
  CARD: "بطاقة بنكية",
  CHECK: "شيكات",
  OTHER: "أخرى",
};

export const PARTY_TYPE_LABELS: Record<string, string> = {
  CUSTOMER: "عميل",
  SUPPLIER: "مورد",
  BOTH: "عميل ومورد",
};

export const WAREHOUSE_TYPE_LABELS: Record<string, string> = {
  SHOWROOM: "معرض",
  MAIN_WAREHOUSE: "مخزن رئيسي",
  STEEL_YARD: "ساحة حديد / مواد ثقيلة",
  OTHER: "أخرى",
};

export const ITEM_TYPE_LABELS: Record<string, string> = {
  COMMERCIAL: "صنف تجاري",
  RAW_MATERIAL: "مادة خام",
  PAINT_BASE: "بيز دهان",
  COLORANT: "صبغة تلوين",
  CUSTOM_MIXED_PAINT: "دهان مخلوط مخصص",
};

export const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  ASSET: "أصول",
  LIABILITY: "التزامات",
  EQUITY: "حقوق ملكية",
  REVENUE: "إيرادات",
  EXPENSE: "مصروفات",
};

export const MOVEMENT_TYPE_LABELS: Record<string, string> = {
  RECEIPT: "وارد",
  ISSUE: "منصرف",
  TRANSFER: "تحويل مخزني",
  ADJUSTMENT: "تسوية جرد",
  MIXING_CONSUMPTION: "استهلاك تلوين",
  MIXING_OUTPUT: "إنتاج تلوين",
  SALES: "مبيعات",
  PURCHASE: "مشتريات",
  SALES_RETURN: "مرتجع مبيعات",
  PURCHASE_RETURN: "مرتجع مشتريات",
};

export const MIXING_STATUS_LABELS: Record<string, string> = {
  DRAFT: "مسودة",
  IN_PROGRESS: "قيد التنفيذ",
  COMPLETED: "مكتمل",
  CANCELLED: "ملغى",
};
