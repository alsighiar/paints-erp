import {
  InvoiceStatus,
  InvoiceType,
  MixingOrderStatus,
  PartyType,
  VoucherStatus,
  VoucherType,
} from "@/app/generated/prisma/client";
import { prisma } from "@/src/lib/db";
import {
  addDecimal,
  multiplyDecimal,
  roundMoney,
  subtractDecimal,
  toDecimal,
} from "@/src/lib/decimal";

const LOW_STOCK_THRESHOLD = 5;

function monthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function monthLabelAr(d: Date): string {
  return d.toLocaleDateString("ar-EG", { month: "short", year: "numeric" });
}

export async function getExecutiveAnalytics(
  tenantId: string,
  options?: { includeCosts?: boolean },
) {
  const includeCosts = options?.includeCosts !== false;
  const now = new Date();
  const sixMonthsStart = new Date(now.getFullYear(), now.getMonth() - 5, 1);

  const [
    invoices,
    parties,
    valuations,
    channels,
    mixingOrders,
  ] = await Promise.all([
    prisma.invoice.findMany({
      where: { tenantId, status: InvoiceStatus.POSTED },
      select: {
        id: true,
        type: true,
        invoiceDate: true,
        subtotal: true,
        discountTotal: true,
        total: true,
        lines: {
          select: {
            itemId: true,
            quantity: true,
            unitCost: true,
            lineTotal: true,
            item: { select: { code: true, name: true } },
          },
        },
      },
    }),
    prisma.party.findMany({
      where: { tenantId, isActive: true },
      select: {
        id: true,
        type: true,
        openingBalance: true,
        invoices: {
          where: { status: InvoiceStatus.POSTED },
          select: { type: true, total: true },
        },
        vouchers: {
          where: { status: VoucherStatus.POSTED },
          select: { type: true, amount: true },
        },
      },
    }),
    prisma.inventoryValuation.findMany({
      where: { tenantId },
      select: {
        warehouseId: true,
        quantityOnHand: true,
        inventoryValue: true,
        warehouse: { select: { id: true, name: true } },
        item: { select: { id: true, code: true, name: true, baseUnit: { select: { symbol: true } } } },
      },
    }),
    prisma.paymentChannel.findMany({
      where: { tenantId, isActive: true },
      select: {
        id: true,
        name: true,
        type: true,
        vouchers: {
          where: { status: VoucherStatus.POSTED },
          select: { type: true, amount: true },
        },
      },
    }),
    prisma.colorMixingOrder.findMany({
      where: { tenantId, status: MixingOrderStatus.COMPLETED },
      select: {
        lines: {
          select: {
            quantity: true,
            totalCost: true,
            item: { select: { id: true, code: true, name: true, type: true } },
          },
        },
      },
    }),
  ]);

  // 1. Totals & Gross Profit
  let totalSales = toDecimal(0);
  let netSalesExTax = toDecimal(0);
  let totalPurchases = toDecimal(0);
  let totalCogs = toDecimal(0);

  // Prepare last 6 months buckets
  const monthBuckets = new Map<
    string,
    { key: string; label: string; sales: ReturnType<typeof toDecimal>; purchases: ReturnType<typeof toDecimal>; cogs: ReturnType<typeof toDecimal> }
  >();
  for (let i = 5; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = monthKey(d);
    monthBuckets.set(key, {
      key,
      label: monthLabelAr(d),
      sales: toDecimal(0),
      purchases: toDecimal(0),
      cogs: toDecimal(0),
    });
  }

  const topItemsMap = new Map<
    string,
    { code: string; name: string; revenue: ReturnType<typeof toDecimal>; quantity: ReturnType<typeof toDecimal> }
  >();

  for (const inv of invoices) {
    const tot = toDecimal(inv.total.toString());
    const netExTax = subtractDecimal(inv.subtotal.toString(), inv.discountTotal.toString());
    const mKey = monthKey(new Date(inv.invoiceDate));
    const bucket = inv.invoiceDate >= sixMonthsStart ? monthBuckets.get(mKey) : undefined;

    if (inv.type === InvoiceType.SALES) {
      totalSales = addDecimal(totalSales, tot);
      netSalesExTax = addDecimal(netSalesExTax, netExTax);
      if (bucket) bucket.sales = addDecimal(bucket.sales, tot);
      for (const l of inv.lines) {
        const lineCogs = multiplyDecimal(l.quantity.toString(), l.unitCost.toString());
        totalCogs = addDecimal(totalCogs, lineCogs);
        if (bucket) bucket.cogs = addDecimal(bucket.cogs, lineCogs);

        const prev = topItemsMap.get(l.itemId) ?? {
          code: l.item.code,
          name: l.item.name,
          revenue: toDecimal(0),
          quantity: toDecimal(0),
        };
        prev.revenue = addDecimal(prev.revenue, l.lineTotal.toString());
        prev.quantity = addDecimal(prev.quantity, l.quantity.toString());
        topItemsMap.set(l.itemId, prev);
      }
    } else if (inv.type === InvoiceType.SALES_RETURN) {
      totalSales = subtractDecimal(totalSales, tot);
      netSalesExTax = subtractDecimal(netSalesExTax, netExTax);
      if (bucket) bucket.sales = subtractDecimal(bucket.sales, tot);
      for (const l of inv.lines) {
        const lineCogs = multiplyDecimal(l.quantity.toString(), l.unitCost.toString());
        totalCogs = subtractDecimal(totalCogs, lineCogs);
        if (bucket) bucket.cogs = subtractDecimal(bucket.cogs, lineCogs);
      }
    } else if (inv.type === InvoiceType.PURCHASE) {
      totalPurchases = addDecimal(totalPurchases, tot);
      if (bucket) bucket.purchases = addDecimal(bucket.purchases, tot);
    } else if (inv.type === InvoiceType.PURCHASE_RETURN) {
      totalPurchases = subtractDecimal(totalPurchases, tot);
      if (bucket) bucket.purchases = subtractDecimal(bucket.purchases, tot);
    }
  }

  const grossProfit = roundMoney(subtractDecimal(netSalesExTax, totalCogs));

  // 2. Receivables & Payables
  let receivables = toDecimal(0);
  let payables = toDecimal(0);
  for (const p of parties) {
    let bal = toDecimal(p.openingBalance.toString());
    const isSuppOnly = p.type === PartyType.SUPPLIER;
    for (const inv of p.invoices) {
      const t = toDecimal(inv.total.toString());
      if (isSuppOnly) {
        if (inv.type === InvoiceType.PURCHASE) bal = addDecimal(bal, t);
        if (inv.type === InvoiceType.PURCHASE_RETURN) bal = subtractDecimal(bal, t);
      } else {
        if (inv.type === InvoiceType.SALES) bal = addDecimal(bal, t);
        if (inv.type === InvoiceType.SALES_RETURN) bal = subtractDecimal(bal, t);
        if (inv.type === InvoiceType.PURCHASE) bal = subtractDecimal(bal, t);
        if (inv.type === InvoiceType.PURCHASE_RETURN) bal = addDecimal(bal, t);
      }
    }
    for (const v of p.vouchers) {
      const amt = toDecimal(v.amount.toString());
      if (isSuppOnly) {
        if (v.type === VoucherType.PAYMENT) bal = subtractDecimal(bal, amt);
        if (v.type === VoucherType.RECEIPT) bal = addDecimal(bal, amt);
      } else {
        if (v.type === VoucherType.RECEIPT) bal = subtractDecimal(bal, amt);
        if (v.type === VoucherType.PAYMENT) bal = addDecimal(bal, amt);
      }
    }
    if (isSuppOnly) {
      if (bal.gt(0)) payables = addDecimal(payables, bal);
    } else {
      if (bal.gt(0)) receivables = addDecimal(receivables, bal);
      if (bal.lt(0)) payables = addDecimal(payables, bal.abs());
    }
  }

  // 3. Inventory Value by Warehouse & Low Stock Alerts
  let inventoryValue = toDecimal(0);
  const whMap = new Map<string, { warehouseName: string; value: ReturnType<typeof toDecimal>; itemsCount: number }>();
  const lowStockItems: Array<{ code: string; name: string; warehouseName: string; qty: string; unit: string }> = [];

  for (const v of valuations) {
    const val = toDecimal(v.inventoryValue.toString());
    const qty = toDecimal(v.quantityOnHand.toString());
    inventoryValue = addDecimal(inventoryValue, val);

    const prev = whMap.get(v.warehouseId) ?? {
      warehouseName: v.warehouse.name,
      value: toDecimal(0),
      itemsCount: 0,
    };
    prev.value = addDecimal(prev.value, val);
    prev.itemsCount += 1;
    whMap.set(v.warehouseId, prev);

    if (qty.lte(LOW_STOCK_THRESHOLD)) {
      lowStockItems.push({
        code: v.item.code,
        name: v.item.name,
        warehouseName: v.warehouse.name,
        qty: qty.toDecimalPlaces(2).toString(),
        unit: v.item.baseUnit.symbol,
      });
    }
  }

  // 4. Payment Channels Distribution
  const paymentChannelsDistribution = channels
    .map((ch) => {
      const volume = ch.vouchers.reduce(
        (acc, v) => addDecimal(acc, v.amount.toString()),
        toDecimal(0),
      );
      return {
        name: ch.name,
        type: ch.type,
        value: roundMoney(volume).toNumber(),
      };
    })
    .filter((c) => c.value > 0);

  // 5. Color Mixing Usage (colorants in ml)
  const mixingMap = new Map<
    string,
    { code: string; name: string; quantityMl: ReturnType<typeof toDecimal>; totalCost: ReturnType<typeof toDecimal> }
  >();
  for (const o of mixingOrders) {
    for (const l of o.lines) {
      if (l.item.type === "COLORANT") {
        const prev = mixingMap.get(l.item.id) ?? {
          code: l.item.code,
          name: l.item.name,
          quantityMl: toDecimal(0),
          totalCost: toDecimal(0),
        };
        prev.quantityMl = addDecimal(prev.quantityMl, l.quantity.toString());
        prev.totalCost = addDecimal(prev.totalCost, l.totalCost.toString());
        mixingMap.set(l.item.id, prev);
      }
    }
  }

  const monthlyTrend = Array.from(monthBuckets.values()).map((b) => ({
    month: b.label,
    sales: roundMoney(b.sales).toNumber(),
    purchases: includeCosts ? roundMoney(b.purchases).toNumber() : 0,
    netProfit: includeCosts ? roundMoney(subtractDecimal(b.sales, b.cogs)).toNumber() : 0,
  }));

  const inventoryByWarehouse = Array.from(whMap.values())
    .map((w) => ({
      warehouseName: w.warehouseName,
      value: includeCosts ? roundMoney(w.value).toNumber() : 0,
      itemsCount: w.itemsCount,
    }))
    .sort((a, b) => b.value - a.value);

  const topItems = Array.from(topItemsMap.values())
    .map((t) => ({
      code: t.code,
      name: t.name.length > 22 ? `${t.name.slice(0, 22)}...` : t.name,
      revenue: roundMoney(t.revenue).toNumber(),
      quantity: t.quantity.toDecimalPlaces(2).toNumber(),
    }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 6);

  const mixingUsage = Array.from(mixingMap.values())
    .map((m) => ({
      code: m.code,
      name: m.name.length > 22 ? `${m.name.slice(0, 22)}...` : m.name,
      quantityMl: m.quantityMl.toDecimalPlaces(2).toNumber(),
      totalCost: includeCosts ? roundMoney(m.totalCost).toNumber() : 0,
    }))
    .sort((a, b) => b.quantityMl - a.quantityMl)
    .slice(0, 6);

  return {
    kpis: {
      totalSales: roundMoney(totalSales).toString(),
      totalPurchases: includeCosts ? roundMoney(totalPurchases).toString() : "0",
      grossProfit: includeCosts ? grossProfit.toString() : "0",
      receivables: roundMoney(receivables).toString(),
      payables: includeCosts ? roundMoney(payables).toString() : "0",
      inventoryValue: includeCosts ? roundMoney(inventoryValue).toString() : "0",
      lowStockCount: lowStockItems.length,
    },
    lowStockItems: lowStockItems.slice(0, 8),
    monthlyTrend,
    inventoryByWarehouse,
    paymentChannelsDistribution,
    topItems,
    mixingUsage,
  };
}
