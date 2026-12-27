import {
  InvoiceStatus,
  InvoiceType,
  PaymentTerms,
  Prisma,
  StockMovementType,
  VoucherStatus,
  VoucherType,
} from "@/app/generated/prisma/client";
import { AppError } from "@/src/lib/api-helpers";
import { logAudit } from "@/src/lib/audit";
import { prisma } from "@/src/lib/db";
import {
  addDecimal,
  divideDecimal,
  multiplyDecimal,
  roundMoney,
  roundQuantity,
  subtractDecimal,
  toDecimal,
} from "@/src/lib/decimal";
import { nextInvoiceNumber } from "@/src/lib/sequences";
import {
  createAndPostJournalEntry,
  getSystemAccount,
  reverseJournalEntryInTx,
} from "./accounting.service";
import { applyStockDecrease, applyStockIncrease } from "./inventory.service";
import { cancelVoucherInTx, createVoucherInTx } from "./vouchers.service";

type Tx = Prisma.TransactionClient;

export type InvoiceLineInput = {
  itemId: string;
  unitId: string;
  quantity: string | number;
  unitPrice: string | number;
  discountRate?: string | number;
  taxRateId?: string | null;
  taxRate?: string | number;
};

export type InvoiceInput = {
  branchId: string;
  warehouseId: string;
  partyId: string;
  type: InvoiceType;
  paymentTerms: PaymentTerms;
  paymentChannelId?: string | null;
  paidAmount?: string | number;
  invoiceDate: string;
  dueDate?: string | null;
  notes?: string | null;
  originalInvoiceId?: string | null;
  lines: InvoiceLineInput[];
};

const INVOICE_PREFIX: Record<InvoiceType, string> = {
  SALES: "INV",
  PURCHASE: "PUR",
  SALES_RETURN: "SRN",
  PURCHASE_RETURN: "PRN",
};

function isStockOutbound(type: InvoiceType): boolean {
  return type === InvoiceType.SALES || type === InvoiceType.PURCHASE_RETURN;
}

function movementTypeForInvoice(type: InvoiceType): StockMovementType {
  switch (type) {
    case InvoiceType.SALES:
      return StockMovementType.SALES;
    case InvoiceType.PURCHASE:
      return StockMovementType.PURCHASE;
    case InvoiceType.SALES_RETURN:
      return StockMovementType.SALES_RETURN;
    case InvoiceType.PURCHASE_RETURN:
      return StockMovementType.PURCHASE_RETURN;
  }
}

async function computeAndApplyInvoice(
  tx: Tx,
  tenantId: string,
  userId: string,
  input: InvoiceInput,
  existingInvoice?: { id: string; invoiceNumber: string },
) {
  if (!input.lines || input.lines.length === 0) {
    throw new AppError("يجب إضافة صنف واحد على الأقل للفاتورة", 400, "EMPTY_LINES");
  }

  const [warehouse, party] = await Promise.all([
    tx.warehouse.findUnique({ where: { tenantId_id: { tenantId, id: input.warehouseId } } }),
    tx.party.findUnique({ where: { tenantId_id: { tenantId, id: input.partyId } } }),
  ]);
  if (!warehouse) throw new AppError("المخزن غير موجود", 404, "NOT_FOUND");
  if (!party) throw new AppError("العميل أو المورد غير موجود", 404, "NOT_FOUND");

  const invoiceDate = new Date(input.invoiceDate);
  const dueDate = input.dueDate ? new Date(input.dueDate) : null;
  const invoiceNumber =
    existingInvoice?.invoiceNumber ??
    (await nextInvoiceNumber(tx, tenantId, INVOICE_PREFIX[input.type]));

  // Preload items & itemUnits & taxRates
  const itemIds = Array.from(new Set(input.lines.map((l) => l.itemId)));
  const items = await tx.item.findMany({
    where: { tenantId, id: { in: itemIds } },
    include: { itemUnits: true },
  });
  const itemMap = new Map(items.map((i) => [i.id, i]));

  const taxIds = input.lines.map((l) => l.taxRateId).filter((x): x is string => Boolean(x));
  const taxRates = taxIds.length
    ? await tx.taxRate.findMany({ where: { tenantId, id: { in: taxIds } } })
    : [];
  const taxMap = new Map(taxRates.map((t) => [t.id, t]));

  let subtotal = toDecimal(0);
  let discountTotal = toDecimal(0);
  let taxTotal = toDecimal(0);
  let grandTotal = toDecimal(0);
  let totalCogs = toDecimal(0);

  const preparedLines: Array<{
    itemId: string;
    unitId: string;
    batchId: string | null;
    lineNumber: number;
    quantity: Prisma.Decimal;
    unitPrice: Prisma.Decimal;
    unitCost: Prisma.Decimal;
    discountRate: Prisma.Decimal;
    discountAmount: Prisma.Decimal;
    taxRateId: string | null;
    taxRate: Prisma.Decimal;
    taxAmount: Prisma.Decimal;
    lineTotal: Prisma.Decimal;
    inventoryAccountId: string;
    revenueAccountId: string;
    cogsAccountId: string;
    baseQty: Prisma.Decimal;
    netBeforeTax: Prisma.Decimal;
  }> = [];

  for (let i = 0; i < input.lines.length; i += 1) {
    const raw = input.lines[i];
    const item = itemMap.get(raw.itemId);
    if (!item) throw new AppError(`الصنف غير موجود (سطر ${i + 1})`, 400, "ITEM_NOT_FOUND");
    const iu = item.itemUnits.find((u) => u.unitId === raw.unitId);
    if (!iu) {
      throw new AppError(
        `وحدة القياس غير مرتبطة بالصنف "${item.name}" (سطر ${i + 1})`,
        400,
        "INVALID_UNIT",
      );
    }

    const qty = roundQuantity(raw.quantity);
    if (qty.lte(0)) throw new AppError(`الكمية يجب أن تكون أكبر من صفر (سطر ${i + 1})`, 400, "INVALID_QTY");
    const unitPrice = roundMoney(raw.unitPrice);
    if (unitPrice.isNegative()) {
      throw new AppError(`السعر لا يمكن أن يكون سالباً (سطر ${i + 1})`, 400, "INVALID_PRICE");
    }
    const discountRate = toDecimal(raw.discountRate ?? 0).toDecimalPlaces(6);
    const gross = roundMoney(multiplyDecimal(qty, unitPrice));
    const discountAmount = roundMoney(divideDecimal(multiplyDecimal(gross, discountRate), 100));
    const netBeforeTax = roundMoney(subtractDecimal(gross, discountAmount));

    const trRecord = raw.taxRateId ? taxMap.get(raw.taxRateId) : undefined;
    const taxRate = trRecord
      ? toDecimal(trRecord.rate.toString())
      : toDecimal(raw.taxRate ?? 0).toDecimalPlaces(6);
    const taxAmount = roundMoney(divideDecimal(multiplyDecimal(netBeforeTax, taxRate), 100));
    const lineTotal = roundMoney(addDecimal(netBeforeTax, taxAmount));

    const factor = toDecimal(iu.conversionFactor.toString());
    const baseQty = roundQuantity(multiplyDecimal(qty, factor));
    const netBaseUnitCost = baseQty.gt(0)
      ? roundMoney(divideDecimal(netBeforeTax, baseQty))
      : toDecimal(0);

    // Apply stock movement
    let lineCostBase = netBaseUnitCost;
    let usedBatchId: string | null = null;
    if (isStockOutbound(input.type)) {
      const dec = await applyStockDecrease(tx, {
        tenantId,
        branchId: input.branchId,
        warehouseId: input.warehouseId,
        itemId: item.id,
        quantityBase: baseQty,
        movementType: movementTypeForInvoice(input.type),
        documentType: "INVOICE",
        documentId: existingInvoice?.id,
        reason: `فاتورة ${invoiceNumber}`,
        movementDate: invoiceDate,
        userId,
      });
      lineCostBase = dec.unitCost;
      usedBatchId = dec.batchId;
      totalCogs = addDecimal(totalCogs, dec.totalCost);
    } else {
      // PURCHASE or SALES_RETURN
      let incomingCost = netBaseUnitCost;
      if (input.type === InvoiceType.SALES_RETURN) {
        const val = await tx.inventoryValuation.findUnique({
          where: {
            tenantId_warehouseId_itemId: {
              tenantId,
              warehouseId: input.warehouseId,
              itemId: item.id,
            },
          },
        });
        if (val && toDecimal(val.weightedAverageCost.toString()).gt(0)) {
          incomingCost = toDecimal(val.weightedAverageCost.toString());
        }
      }
      const inc = await applyStockIncrease(tx, {
        tenantId,
        branchId: input.branchId,
        warehouseId: input.warehouseId,
        itemId: item.id,
        quantityBase: baseQty,
        unitCost: incomingCost,
        movementType: movementTypeForInvoice(input.type),
        documentType: "INVOICE",
        documentId: existingInvoice?.id,
        reason: `فاتورة ${invoiceNumber}`,
        movementDate: invoiceDate,
        userId,
      });
      lineCostBase = inc.unitCost;
      usedBatchId = inc.batchId;
      totalCogs = addDecimal(totalCogs, inc.totalCost);
    }

    subtotal = addDecimal(subtotal, gross);
    discountTotal = addDecimal(discountTotal, discountAmount);
    taxTotal = addDecimal(taxTotal, taxAmount);
    grandTotal = addDecimal(grandTotal, lineTotal);

    preparedLines.push({
      itemId: item.id,
      unitId: raw.unitId,
      batchId: usedBatchId,
      lineNumber: i + 1,
      quantity: qty,
      unitPrice,
      unitCost: roundMoney(multiplyDecimal(lineCostBase, factor)),
      discountRate,
      discountAmount,
      taxRateId: trRecord?.id ?? null,
      taxRate,
      taxAmount,
      lineTotal,
      inventoryAccountId: item.inventoryAccountId,
      revenueAccountId: item.revenueAccountId,
      cogsAccountId: item.cogsAccountId,
      baseQty,
      netBeforeTax,
    });
  }

  subtotal = roundMoney(subtotal);
  discountTotal = roundMoney(discountTotal);
  taxTotal = roundMoney(taxTotal);
  grandTotal = roundMoney(grandTotal);
  const netRevenue = roundMoney(subtractDecimal(subtotal, discountTotal));

  // Build balanced journal entry
  const arAccId = party.receivableAccountId ?? (await getSystemAccount(tx, tenantId, "1201")).id;
  const apAccId = party.payableAccountId ?? (await getSystemAccount(tx, tenantId, "2101")).id;
  const vatOutAcc = await getSystemAccount(tx, tenantId, "2201");
  const vatInAcc = await getSystemAccount(tx, tenantId, "1401");
  const revAcc = await getSystemAccount(tx, tenantId, "4101");
  const salesRetAcc = await getSystemAccount(tx, tenantId, "4102");
  const invAcc = await getSystemAccount(tx, tenantId, "1301");
  const cogsAcc = await getSystemAccount(tx, tenantId, "5101");

  const journalLines: Array<{ accountId: string; partyId?: string | null; description?: string; debit: string; credit: string }> = [];

  if (input.type === InvoiceType.SALES) {
    journalLines.push({ accountId: arAccId, partyId: party.id, debit: grandTotal.toString(), credit: "0", description: `مبيعات ${invoiceNumber}` });
    journalLines.push({ accountId: revAcc.id, debit: "0", credit: netRevenue.toString(), description: `إيرادات مبيعات ${invoiceNumber}` });
    if (taxTotal.gt(0)) {
      journalLines.push({ accountId: vatOutAcc.id, debit: "0", credit: taxTotal.toString(), description: `ضريبة مخرجات ${invoiceNumber}` });
    }
    if (totalCogs.gt(0)) {
      journalLines.push({ accountId: cogsAcc.id, debit: roundMoney(totalCogs).toString(), credit: "0", description: `تكلفة مبيعات ${invoiceNumber}` });
      journalLines.push({ accountId: invAcc.id, debit: "0", credit: roundMoney(totalCogs).toString(), description: `صرف مخزون ${invoiceNumber}` });
    }
  } else if (input.type === InvoiceType.PURCHASE) {
    journalLines.push({ accountId: invAcc.id, debit: netRevenue.toString(), credit: "0", description: `مشتريات مخزون ${invoiceNumber}` });
    if (taxTotal.gt(0)) {
      journalLines.push({ accountId: vatInAcc.id, debit: taxTotal.toString(), credit: "0", description: `ضريبة مدخلات ${invoiceNumber}` });
    }
    journalLines.push({ accountId: apAccId, partyId: party.id, debit: "0", credit: grandTotal.toString(), description: `مشتريات ${invoiceNumber}` });
  } else if (input.type === InvoiceType.SALES_RETURN) {
    journalLines.push({ accountId: salesRetAcc.id, debit: netRevenue.toString(), credit: "0", description: `مرتجع مبيعات ${invoiceNumber}` });
    if (taxTotal.gt(0)) {
      journalLines.push({ accountId: vatOutAcc.id, debit: taxTotal.toString(), credit: "0", description: `عكس ضريبة مخرجات ${invoiceNumber}` });
    }
    journalLines.push({ accountId: arAccId, partyId: party.id, debit: "0", credit: grandTotal.toString(), description: `مرتجع مبيعات ${invoiceNumber}` });
    if (totalCogs.gt(0)) {
      journalLines.push({ accountId: invAcc.id, debit: roundMoney(totalCogs).toString(), credit: "0", description: `رد مخزون ${invoiceNumber}` });
      journalLines.push({ accountId: cogsAcc.id, debit: "0", credit: roundMoney(totalCogs).toString(), description: `عكس تكلفة مبيعات ${invoiceNumber}` });
    }
  } else {
    // PURCHASE_RETURN
    journalLines.push({ accountId: apAccId, partyId: party.id, debit: grandTotal.toString(), credit: "0", description: `مرتجع مشتريات ${invoiceNumber}` });
    journalLines.push({ accountId: invAcc.id, debit: "0", credit: netRevenue.toString(), description: `مرتجع مشتريات ${invoiceNumber}` });
    if (taxTotal.gt(0)) {
      journalLines.push({ accountId: vatInAcc.id, debit: "0", credit: taxTotal.toString(), description: `عكس ضريبة مدخلات ${invoiceNumber}` });
    }
  }

  const journalEntry = await createAndPostJournalEntry(tx, {
    tenantId,
    branchId: input.branchId,
    userId,
    entryDate: invoiceDate,
    description: `فاتورة ${invoiceNumber} - ${party.name}`,
    lines: journalLines,
  });

  // Create or update invoice
  const lineCreateData = preparedLines.map((l) => ({
    tenantId,
    itemId: l.itemId,
    unitId: l.unitId,
    batchId: l.batchId,
    lineNumber: l.lineNumber,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    unitCost: l.unitCost,
    discountRate: l.discountRate,
    discountAmount: l.discountAmount,
    taxRateId: l.taxRateId,
    taxRate: l.taxRate,
    taxAmount: l.taxAmount,
    lineTotal: l.lineTotal,
  }));

  let invoice;
  if (existingInvoice) {
    await tx.invoiceLine.deleteMany({ where: { tenantId, invoiceId: existingInvoice.id } });
    invoice = await tx.invoice.update({
      where: { tenantId_id: { tenantId, id: existingInvoice.id } },
      data: {
        branchId: input.branchId,
        warehouseId: input.warehouseId,
        partyId: party.id,
        journalEntryId: journalEntry.id,
        type: input.type,
        status: InvoiceStatus.POSTED,
        paymentTerms: input.paymentTerms,
        invoiceDate,
        dueDate,
        subtotal,
        discountTotal,
        taxTotal,
        total: grandTotal,
        notes: input.notes?.trim() || null,
        postedAt: new Date(),
        lines: { create: lineCreateData },
      },
      include: {
        party: { select: { id: true, name: true, code: true } },
        warehouse: { select: { id: true, name: true } },
        lines: { include: { item: { select: { id: true, name: true, code: true } }, unit: { select: { id: true, name: true, symbol: true } } } },
        journalEntry: { select: { id: true, entryNumber: true } },
      },
    });
  } else {
    invoice = await tx.invoice.create({
      data: {
        tenantId,
        branchId: input.branchId,
        warehouseId: input.warehouseId,
        partyId: party.id,
        createdById: userId,
        journalEntryId: journalEntry.id,
        originalInvoiceId: input.originalInvoiceId || null,
        invoiceNumber,
        type: input.type,
        status: InvoiceStatus.POSTED,
        paymentTerms: input.paymentTerms,
        invoiceDate,
        dueDate,
        subtotal,
        discountTotal,
        taxTotal,
        total: grandTotal,
        notes: input.notes?.trim() || null,
        postedAt: new Date(),
        lines: { create: lineCreateData },
      },
      include: {
        party: { select: { id: true, name: true, code: true } },
        warehouse: { select: { id: true, name: true } },
        lines: { include: { item: { select: { id: true, name: true, code: true } }, unit: { select: { id: true, name: true, symbol: true } } } },
        journalEntry: { select: { id: true, entryNumber: true } },
      },
    });
  }

  // Handle immediate cash/partial payment voucher
  if (input.paymentTerms === PaymentTerms.CASH || input.paymentTerms === PaymentTerms.PARTIAL) {
    const payAmt =
      input.paymentTerms === PaymentTerms.CASH
        ? grandTotal
        : roundMoney(input.paidAmount ?? 0);

    if (payAmt.gt(0) && input.paymentChannelId) {
      if (payAmt.gt(grandTotal)) {
        throw new AppError("المبلغ المدفوع يتجاوز إجمالي الفاتورة", 400, "OVERPAYMENT");
      }
      const vType =
        input.type === InvoiceType.SALES || input.type === InvoiceType.PURCHASE_RETURN
          ? VoucherType.RECEIPT
          : VoucherType.PAYMENT;

      await createVoucherInTx(tx, {
        tenantId,
        branchId: input.branchId,
        partyId: party.id,
        paymentChannelId: input.paymentChannelId,
        userId,
        type: vType,
        voucherDate: invoiceDate,
        amount: payAmt,
        notes: `سداد تلقائي للفاتورة ${invoiceNumber}`,
        allocations: [{ invoiceId: invoice.id, amount: payAmt }],
      });
    }
  }

  return invoice;
}

async function reverseInvoiceStock(
  tx: Tx,
  tenantId: string,
  userId: string,
  invoice: {
    id: string;
    invoiceNumber: string;
    branchId: string;
    warehouseId: string | null;
    type: InvoiceType;
    lines: Array<{
      itemId: string;
      unitId: string;
      batchId: string | null;
      quantity: Prisma.Decimal;
      unitCost: Prisma.Decimal;
      item: { itemUnits: Array<{ unitId: string; conversionFactor: Prisma.Decimal }> };
    }>;
  },
  reason: string,
) {
  if (!invoice.warehouseId) return;
  for (const line of invoice.lines) {
    const iu = line.item.itemUnits.find((u) => u.unitId === line.unitId);
    const factor = iu ? toDecimal(iu.conversionFactor.toString()) : toDecimal(1);
    const baseQty = roundQuantity(multiplyDecimal(line.quantity.toString(), factor));
    const baseCost = factor.gt(0)
      ? roundMoney(divideDecimal(line.unitCost.toString(), factor))
      : toDecimal(0);

    if (isStockOutbound(invoice.type)) {
      await applyStockIncrease(tx, {
        tenantId,
        branchId: invoice.branchId,
        warehouseId: invoice.warehouseId,
        itemId: line.itemId,
        batchId: line.batchId,
        quantityBase: baseQty,
        unitCost: baseCost,
        movementType: StockMovementType.ADJUSTMENT,
        documentType: "INVOICE_REVERSAL",
        documentId: invoice.id,
        reason: `عكس فاتورة ${invoice.invoiceNumber}: ${reason}`,
        userId,
      });
    } else {
      await applyStockDecrease(tx, {
        tenantId,
        branchId: invoice.branchId,
        warehouseId: invoice.warehouseId,
        itemId: line.itemId,
        batchId: line.batchId,
        quantityBase: baseQty,
        movementType: StockMovementType.ADJUSTMENT,
        documentType: "INVOICE_REVERSAL",
        documentId: invoice.id,
        reason: `عكس فاتورة ${invoice.invoiceNumber}: ${reason}`,
        userId,
        allowNegative: true,
      });
    }
  }
}

export async function createInvoice(tenantId: string, userId: string, input: InvoiceInput) {
  return prisma.$transaction(async (tx) => {
    const invoice = await computeAndApplyInvoice(tx, tenantId, userId, input);
    await logAudit(
      {
        tenantId,
        userId,
        action: "CREATE_INVOICE",
        entityType: "Invoice",
        entityId: invoice.id,
        newValue: {
          invoiceNumber: invoice.invoiceNumber,
          type: invoice.type,
          total: invoice.total.toString(),
          paymentTerms: invoice.paymentTerms,
        },
      },
      tx,
    );
    return invoice;
  });
}

export async function updateInvoice(
  tenantId: string,
  userId: string,
  id: string,
  input: InvoiceInput & { reason: string },
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.invoice.findUnique({
      where: { tenantId_id: { tenantId, id } },
      include: {
        lines: { include: { item: { include: { itemUnits: true } } } },
        allocations: { include: { voucher: true } },
      },
    });
    if (!existing) throw new AppError("الفاتورة غير موجودة", 404, "NOT_FOUND");
    if (existing.status === InvoiceStatus.CANCELLED) {
      throw new AppError("لا يمكن تعديل فاتورة ملغاة", 400, "CANCELLED_INVOICE");
    }

    const oldSnapshot = {
      invoiceNumber: existing.invoiceNumber,
      total: existing.total.toString(),
      partyId: existing.partyId,
      warehouseId: existing.warehouseId,
      linesCount: existing.lines.length,
    };

    // Reverse existing stock, journal, and allocations
    await reverseInvoiceStock(tx, tenantId, userId, existing, `تعديل فاتورة: ${input.reason}`);
    if (existing.journalEntryId) {
      await reverseJournalEntryInTx(tx, tenantId, userId, existing.journalEntryId, `تعديل فاتورة: ${input.reason}`);
    }
    for (const alloc of existing.allocations) {
      if (alloc.voucher.status === VoucherStatus.POSTED) {
        await cancelVoucherInTx(tx, tenantId, userId, alloc.voucher.id, `تعديل الفاتورة ${existing.invoiceNumber}`);
      }
    }
    await tx.voucherAllocation.deleteMany({ where: { tenantId, invoiceId: id } });

    const updated = await computeAndApplyInvoice(tx, tenantId, userId, input, {
      id: existing.id,
      invoiceNumber: existing.invoiceNumber,
    });

    await logAudit(
      {
        tenantId,
        userId,
        action: "EDIT_INVOICE",
        entityType: "Invoice",
        entityId: id,
        reason: input.reason,
        oldValue: oldSnapshot,
        newValue: {
          invoiceNumber: updated.invoiceNumber,
          total: updated.total.toString(),
          partyId: updated.partyId,
          warehouseId: updated.warehouseId,
          linesCount: updated.lines.length,
        },
      },
      tx,
    );

    return updated;
  });
}

export async function cancelInvoice(
  tenantId: string,
  userId: string,
  id: string,
  reason: string,
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.invoice.findUnique({
      where: { tenantId_id: { tenantId, id } },
      include: {
        lines: { include: { item: { include: { itemUnits: true } } } },
        allocations: { include: { voucher: true } },
      },
    });
    if (!existing) throw new AppError("الفاتورة غير موجودة", 404, "NOT_FOUND");
    if (existing.status === InvoiceStatus.CANCELLED) {
      throw new AppError("الفاتورة ملغاة بالفعل", 400, "ALREADY_CANCELLED");
    }

    await reverseInvoiceStock(tx, tenantId, userId, existing, reason);
    if (existing.journalEntryId) {
      await reverseJournalEntryInTx(tx, tenantId, userId, existing.journalEntryId, reason);
    }
    for (const alloc of existing.allocations) {
      if (alloc.voucher.status === VoucherStatus.POSTED) {
        await cancelVoucherInTx(tx, tenantId, userId, alloc.voucher.id, `إلغاء الفاتورة ${existing.invoiceNumber}: ${reason}`);
      }
    }

    const cancelled = await tx.invoice.update({
      where: { tenantId_id: { tenantId, id } },
      data: {
        status: InvoiceStatus.CANCELLED,
        cancellationReason: reason,
      },
    });

    await logAudit(
      {
        tenantId,
        userId,
        action: "CANCEL_INVOICE",
        entityType: "Invoice",
        entityId: id,
        reason,
        oldValue: { status: existing.status, total: existing.total.toString() },
        newValue: { status: InvoiceStatus.CANCELLED },
      },
      tx,
    );

    return cancelled;
  });
}

export async function listInvoices(
  tenantId: string,
  filters?: {
    fromDate?: string;
    toDate?: string;
    invoiceNumber?: string;
    partyId?: string;
    warehouseId?: string;
    type?: InvoiceType;
    status?: InvoiceStatus;
  },
  options?: { includeCosts?: boolean },
) {
  const invoices = await prisma.invoice.findMany({
    where: {
      tenantId,
      ...(filters?.type ? { type: filters.type } : {}),
      ...(filters?.status ? { status: filters.status } : {}),
      ...(filters?.partyId ? { partyId: filters.partyId } : {}),
      ...(filters?.warehouseId ? { warehouseId: filters.warehouseId } : {}),
      ...(filters?.invoiceNumber?.trim()
        ? { invoiceNumber: { contains: filters.invoiceNumber.trim(), mode: "insensitive" } }
        : {}),
      ...(filters?.fromDate || filters?.toDate
        ? {
            invoiceDate: {
              ...(filters.fromDate ? { gte: new Date(filters.fromDate) } : {}),
              ...(filters.toDate ? { lte: new Date(filters.toDate) } : {}),
            },
          }
        : {}),
    },
    orderBy: [{ invoiceDate: "desc" }, { createdAt: "desc" }],
    take: 300,
    include: {
      party: { select: { id: true, code: true, name: true } },
      warehouse: { select: { id: true, name: true } },
      branch: { select: { id: true, name: true } },
      createdBy: { select: { id: true, name: true } },
      journalEntry: { select: { id: true, entryNumber: true } },
      allocations: {
        where: { voucher: { status: VoucherStatus.POSTED } },
        select: { amount: true },
      },
      _count: { select: { lines: true } },
    },
  });

  return invoices.map(({ allocations, ...inv }) => {
    const paid = allocations.reduce((acc, a) => addDecimal(acc, a.amount.toString()), toDecimal(0));
    const remaining = roundMoney(subtractDecimal(inv.total.toString(), paid));
    return {
      ...inv,
      paidAmount: roundMoney(paid).toString(),
      remainingAmount: remaining.isNegative() ? "0.0000" : remaining.toString(),
      ...(options?.includeCosts === false ? { journalEntry: null } : {}),
    };
  });
}

export async function getInvoiceById(
  tenantId: string,
  id: string,
  options?: { includeCosts?: boolean },
) {
  const inv = await prisma.invoice.findUnique({
    where: { tenantId_id: { tenantId, id } },
    include: {
      party: true,
      warehouse: true,
      branch: true,
      createdBy: { select: { id: true, name: true } },
      journalEntry: {
        include: {
          lines: {
            include: { account: { select: { code: true, name: true } } },
          },
        },
      },
      allocations: {
        include: {
          voucher: {
            select: {
              id: true,
              voucherNumber: true,
              status: true,
              voucherDate: true,
              paymentChannel: { select: { name: true } },
            },
          },
        },
      },
      lines: {
        orderBy: { lineNumber: "asc" },
        include: {
          item: { select: { id: true, code: true, barcode: true, name: true } },
          unit: { select: { id: true, name: true, symbol: true } },
        },
      },
    },
  });
  if (!inv) throw new AppError("الفاتورة غير موجودة", 404, "NOT_FOUND");

  const paid = inv.allocations
    .filter((a) => a.voucher.status === VoucherStatus.POSTED)
    .reduce((acc, a) => addDecimal(acc, a.amount.toString()), toDecimal(0));
  const remaining = roundMoney(subtractDecimal(inv.total.toString(), paid));

  return {
    ...inv,
    paidAmount: roundMoney(paid).toString(),
    remainingAmount: remaining.isNegative() ? "0.0000" : remaining.toString(),
    lines:
      options?.includeCosts === false
        ? inv.lines.map((l) => ({ ...l, unitCost: "0" }))
        : inv.lines,
  };
}
