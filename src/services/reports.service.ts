import {
  InvoiceStatus,
  InvoiceType,
  JournalEntryStatus,
  MixingOrderStatus,
  PartyType,
  VoucherStatus,
  VoucherType,
} from "@/app/generated/prisma/client";
import { prisma } from "@/src/lib/db";
import {
  addDecimal,
  roundMoney,
  subtractDecimal,
  toDecimal,
} from "@/src/lib/decimal";

export type ReportFilters = {
  fromDate?: string;
  toDate?: string;
  branchId?: string;
  warehouseId?: string;
  partyId?: string;
  mode?: "summary" | "detailed";
};

function dateRange(fromDate?: string, toDate?: string) {
  if (!fromDate && !toDate) return undefined;
  return {
    ...(fromDate ? { gte: new Date(fromDate) } : {}),
    ...(toDate ? { lte: new Date(toDate) } : {}),
  };
}

// 1. Treasury & Payment Channels
export async function reportTreasury(tenantId: string, filters: ReportFilters) {
  const channels = await prisma.paymentChannel.findMany({
    where: { tenantId },
    orderBy: { code: "asc" },
    include: {
      account: { select: { id: true, code: true, name: true } },
      vouchers: {
        where: {
          status: VoucherStatus.POSTED,
          ...(filters.branchId ? { branchId: filters.branchId } : {}),
          ...(dateRange(filters.fromDate, filters.toDate)
            ? { voucherDate: dateRange(filters.fromDate, filters.toDate) }
            : {}),
        },
        include: { party: { select: { name: true } } },
        orderBy: { voucherDate: "asc" },
      },
    },
  });

  const rows = channels.map((ch) => {
    let totalIn = toDecimal(0);
    let totalOut = toDecimal(0);
    for (const v of ch.vouchers) {
      if (v.type === VoucherType.RECEIPT) totalIn = addDecimal(totalIn, v.amount.toString());
      else totalOut = addDecimal(totalOut, v.amount.toString());
    }
    const net = roundMoney(subtractDecimal(totalIn, totalOut));
    return {
      channelId: ch.id,
      code: ch.code,
      name: ch.name,
      type: ch.type,
      accountName: ch.account.name,
      receiptsCount: ch.vouchers.filter((v) => v.type === VoucherType.RECEIPT).length,
      paymentsCount: ch.vouchers.filter((v) => v.type === VoucherType.PAYMENT).length,
      totalIn: roundMoney(totalIn).toString(),
      totalOut: roundMoney(totalOut).toString(),
      netBalance: net.toString(),
      movements:
        filters.mode === "detailed"
          ? ch.vouchers.map((v) => ({
              id: v.id,
              voucherNumber: v.voucherNumber,
              date: v.voucherDate.toISOString().slice(0, 10),
              type: v.type,
              partyName: v.party.name,
              amount: v.amount.toString(),
              notes: v.notes ?? "",
            }))
          : [],
    };
  });

  const grandIn = rows.reduce((s, r) => addDecimal(s, r.totalIn), toDecimal(0));
  const grandOut = rows.reduce((s, r) => addDecimal(s, r.totalOut), toDecimal(0));
  return {
    rows,
    summary: {
      totalIn: roundMoney(grandIn).toString(),
      totalOut: roundMoney(grandOut).toString(),
      netBalance: roundMoney(subtractDecimal(grandIn, grandOut)).toString(),
    },
  };
}

// 2. Stock Balances per Warehouse & Item
export async function reportStockBalances(
  tenantId: string,
  filters: ReportFilters,
  includeCosts = true,
) {
  const valuations = await prisma.inventoryValuation.findMany({
    where: {
      tenantId,
      ...(filters.warehouseId ? { warehouseId: filters.warehouseId } : {}),
      ...(filters.branchId ? { warehouse: { branchId: filters.branchId } } : {}),
    },
    include: {
      warehouse: { select: { id: true, code: true, name: true, branch: { select: { name: true } } } },
      item: {
        select: {
          id: true,
          code: true,
          barcode: true,
          name: true,
          type: true,
          baseUnit: { select: { name: true, symbol: true } },
          category: { select: { name: true } },
        },
      },
    },
    orderBy: [{ warehouse: { code: "asc" } }, { item: { code: "asc" } }],
  });

  const rows = valuations.map((v) => ({
    warehouseCode: v.warehouse.code,
    warehouseName: v.warehouse.name,
    branchName: v.warehouse.branch.name,
    itemCode: v.item.code,
    barcode: v.item.barcode ?? "—",
    itemName: v.item.name,
    categoryName: v.item.category?.name ?? "—",
    unit: v.item.baseUnit.symbol,
    quantityOnHand: v.quantityOnHand.toString(),
    weightedAverageCost: includeCosts ? v.weightedAverageCost.toString() : "0",
    inventoryValue: includeCosts ? v.inventoryValue.toString() : "0",
  }));

  const totalValue = includeCosts
    ? roundMoney(rows.reduce((s, r) => addDecimal(s, r.inventoryValue), toDecimal(0))).toString()
    : "0";
  const totalQty = rows
    .reduce((s, r) => addDecimal(s, r.quantityOnHand), toDecimal(0))
    .toDecimalPlaces(4)
    .toString();

  return {
    rows,
    summary: { itemsCount: rows.length, totalQty, totalValue },
  };
}

// 3. Sales & Purchases
export async function reportSalesPurchases(tenantId: string, filters: ReportFilters) {
  const invoices = await prisma.invoice.findMany({
    where: {
      tenantId,
      status: InvoiceStatus.POSTED,
      ...(filters.branchId ? { branchId: filters.branchId } : {}),
      ...(filters.warehouseId ? { warehouseId: filters.warehouseId } : {}),
      ...(filters.partyId ? { partyId: filters.partyId } : {}),
      ...(dateRange(filters.fromDate, filters.toDate)
        ? { invoiceDate: dateRange(filters.fromDate, filters.toDate) }
        : {}),
    },
    orderBy: [{ invoiceDate: "desc" }, { createdAt: "desc" }],
    include: {
      party: { select: { name: true, code: true } },
      warehouse: { select: { name: true } },
    },
  });

  let salesTotal = toDecimal(0);
  let salesReturns = toDecimal(0);
  let purchasesTotal = toDecimal(0);
  let purchaseReturns = toDecimal(0);

  const rows = invoices.map((inv) => {
    const t = toDecimal(inv.total.toString());
    if (inv.type === InvoiceType.SALES) salesTotal = addDecimal(salesTotal, t);
    if (inv.type === InvoiceType.SALES_RETURN) salesReturns = addDecimal(salesReturns, t);
    if (inv.type === InvoiceType.PURCHASE) purchasesTotal = addDecimal(purchasesTotal, t);
    if (inv.type === InvoiceType.PURCHASE_RETURN) purchaseReturns = addDecimal(purchaseReturns, t);

    return {
      invoiceNumber: inv.invoiceNumber,
      date: inv.invoiceDate.toISOString().slice(0, 10),
      type: inv.type,
      paymentTerms: inv.paymentTerms,
      partyName: inv.party.name,
      warehouseName: inv.warehouse?.name ?? "—",
      subtotal: inv.subtotal.toString(),
      discountTotal: inv.discountTotal.toString(),
      taxTotal: inv.taxTotal.toString(),
      total: inv.total.toString(),
    };
  });

  const netSales = roundMoney(subtractDecimal(salesTotal, salesReturns));
  const netPurchases = roundMoney(subtractDecimal(purchasesTotal, purchaseReturns));

  return {
    rows,
    summary: {
      salesTotal: roundMoney(salesTotal).toString(),
      salesReturns: roundMoney(salesReturns).toString(),
      netSales: netSales.toString(),
      purchasesTotal: roundMoney(purchasesTotal).toString(),
      purchaseReturns: roundMoney(purchaseReturns).toString(),
      netPurchases: netPurchases.toString(),
      count: rows.length,
    },
  };
}

// 4. Party Statements
export async function reportPartyStatements(tenantId: string, filters: ReportFilters) {
  const parties = await prisma.party.findMany({
    where: {
      tenantId,
      ...(filters.partyId ? { id: filters.partyId } : {}),
    },
    orderBy: { code: "asc" },
    include: {
      invoices: {
        where: {
          status: InvoiceStatus.POSTED,
          ...(dateRange(filters.fromDate, filters.toDate)
            ? { invoiceDate: dateRange(filters.fromDate, filters.toDate) }
            : {}),
        },
        orderBy: { invoiceDate: "asc" },
      },
      vouchers: {
        where: {
          status: VoucherStatus.POSTED,
          ...(dateRange(filters.fromDate, filters.toDate)
            ? { voucherDate: dateRange(filters.fromDate, filters.toDate) }
            : {}),
        },
        orderBy: { voucherDate: "asc" },
        include: { paymentChannel: { select: { name: true } } },
      },
    },
  });

  const rows = parties.map((p) => {
    const isSupp = p.type === PartyType.SUPPLIER;
    let debit = toDecimal(0);
    let credit = toDecimal(0);
    const ledger: Array<{ date: string; ref: string; description: string; debit: string; credit: string }> = [];

    for (const inv of p.invoices) {
      const amt = roundMoney(inv.total.toString());
      const invIsDebit =
        inv.type === InvoiceType.SALES || inv.type === InvoiceType.PURCHASE_RETURN;
      if (invIsDebit) {
        debit = addDecimal(debit, amt);
        ledger.push({
          date: inv.invoiceDate.toISOString().slice(0, 10),
          ref: inv.invoiceNumber,
          description: `فاتورة ${inv.type}`,
          debit: amt.toString(),
          credit: "0.0000",
        });
      } else {
        credit = addDecimal(credit, amt);
        ledger.push({
          date: inv.invoiceDate.toISOString().slice(0, 10),
          ref: inv.invoiceNumber,
          description: `فاتورة ${inv.type}`,
          debit: "0.0000",
          credit: amt.toString(),
        });
      }
    }

    for (const v of p.vouchers) {
      const amt = roundMoney(v.amount.toString());
      if (v.type === VoucherType.PAYMENT) {
        debit = addDecimal(debit, amt);
        ledger.push({
          date: v.voucherDate.toISOString().slice(0, 10),
          ref: v.voucherNumber,
          description: `سند صرف (${v.paymentChannel.name})`,
          debit: amt.toString(),
          credit: "0.0000",
        });
      } else {
        credit = addDecimal(credit, amt);
        ledger.push({
          date: v.voucherDate.toISOString().slice(0, 10),
          ref: v.voucherNumber,
          description: `سند قبض (${v.paymentChannel.name})`,
          debit: "0.0000",
          credit: amt.toString(),
        });
      }
    }

    ledger.sort((a, b) => a.date.localeCompare(b.date));
    const opening = toDecimal(p.openingBalance.toString());
    const closing = isSupp
      ? addDecimal(opening, subtractDecimal(credit, debit))
      : addDecimal(opening, subtractDecimal(debit, credit));

    return {
      partyId: p.id,
      code: p.code,
      name: p.name,
      type: p.type,
      openingBalance: roundMoney(opening).toString(),
      totalDebit: roundMoney(debit).toString(),
      totalCredit: roundMoney(credit).toString(),
      closingBalance: roundMoney(closing).toString(),
      ledger: filters.mode === "detailed" ? ledger : [],
    };
  });

  return { rows, summary: { partiesCount: rows.length } };
}

// 5. Color Mixing Costs
export async function reportColorMixingCosts(tenantId: string, filters: ReportFilters) {
  const orders = await prisma.colorMixingOrder.findMany({
    where: {
      tenantId,
      status: MixingOrderStatus.COMPLETED,
      ...(filters.branchId ? { branchId: filters.branchId } : {}),
      ...(filters.warehouseId ? { warehouseId: filters.warehouseId } : {}),
      ...(filters.fromDate || filters.toDate
        ? {
            orderDate: {
              ...(filters.fromDate ? { gte: new Date(filters.fromDate) } : {}),
              ...(filters.toDate ? { lte: new Date(`${filters.toDate}T23:59:59.999Z`) } : {}),
            },
          }
        : {}),
    },
    orderBy: { orderDate: "desc" },
    include: {
      formula: { select: { code: true, name: true, outputItem: { select: { name: true } } } },
      warehouse: { select: { name: true } },
      lines: { include: { item: { select: { name: true, baseUnit: { select: { symbol: true } } } } } },
    },
  });

  const rows = orders.map((o) => ({
    orderNumber: o.orderNumber,
    date: o.orderDate.toISOString().slice(0, 10),
    formulaName: o.formula?.name ?? "—",
    outputItem: o.formula?.outputItem.name ?? "—",
    warehouseName: o.warehouse.name,
    outputQuantity: o.outputQuantity.toString(),
    actualUnitCost: o.actualUnitCost.toString(),
    actualTotalCost: o.actualTotalCost.toString(),
    ingredientsCount: o.lines.length,
  }));

  const totalCost = roundMoney(
    rows.reduce((s, r) => addDecimal(s, r.actualTotalCost), toDecimal(0)),
  ).toString();
  const totalQty = rows
    .reduce((s, r) => addDecimal(s, r.outputQuantity), toDecimal(0))
    .toDecimalPlaces(4)
    .toString();

  return {
    rows,
    summary: { ordersCount: rows.length, totalQty, totalCost },
  };
}

// 6. Trial Balance
export async function reportTrialBalance(tenantId: string, filters: ReportFilters) {
  const accounts = await prisma.account.findMany({
    where: { tenantId, isPostingAllowed: true },
    orderBy: { code: "asc" },
    include: {
      journalLines: {
        where: {
          journalEntry: {
            status: JournalEntryStatus.POSTED,
            ...(filters.branchId ? { branchId: filters.branchId } : {}),
            ...(dateRange(filters.fromDate, filters.toDate)
              ? { entryDate: dateRange(filters.fromDate, filters.toDate) }
              : {}),
          },
        },
        select: { debit: true, credit: true },
      },
    },
  });

  let sumDebit = toDecimal(0);
  let sumCredit = toDecimal(0);
  let sumBalDebit = toDecimal(0);
  let sumBalCredit = toDecimal(0);

  const rows = accounts
    .map((acc) => {
      let debit = toDecimal(0);
      let credit = toDecimal(0);
      for (const l of acc.journalLines) {
        debit = addDecimal(debit, l.debit.toString());
        credit = addDecimal(credit, l.credit.toString());
      }
      const net = subtractDecimal(debit, credit);
      const balDebit = net.gt(0) ? net : toDecimal(0);
      const balCredit = net.lt(0) ? net.abs() : toDecimal(0);
      sumDebit = addDecimal(sumDebit, debit);
      sumCredit = addDecimal(sumCredit, credit);
      sumBalDebit = addDecimal(sumBalDebit, balDebit);
      sumBalCredit = addDecimal(sumBalCredit, balCredit);

      return {
        code: acc.code,
        name: acc.name,
        type: acc.type,
        totalDebit: roundMoney(debit).toString(),
        totalCredit: roundMoney(credit).toString(),
        balanceDebit: roundMoney(balDebit).toString(),
        balanceCredit: roundMoney(balCredit).toString(),
      };
    })
    .filter((r) => filters.mode === "detailed" || !toDecimal(r.totalDebit).isZero() || !toDecimal(r.totalCredit).isZero());

  return {
    rows,
    summary: {
      totalDebit: roundMoney(sumDebit).toString(),
      totalCredit: roundMoney(sumCredit).toString(),
      balanceDebit: roundMoney(sumBalDebit).toString(),
      balanceCredit: roundMoney(sumBalCredit).toString(),
      isBalanced: roundMoney(sumDebit).equals(roundMoney(sumCredit)),
    },
  };
}
