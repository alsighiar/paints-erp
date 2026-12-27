import { MixingOrderStatus, StockMovementType } from "@/app/generated/prisma/client";
import { AppError } from "@/src/lib/api-helpers";
import { logAudit } from "@/src/lib/audit";
import { prisma } from "@/src/lib/db";
import {
  addDecimal,
  divideDecimal,
  multiplyDecimal,
  roundMoney,
  roundQuantity,
  toDecimal,
} from "@/src/lib/decimal";
import { nextMixingOrderNumber } from "@/src/lib/sequences";
import {
  createAndPostJournalEntry,
  reverseJournalEntryInTx,
} from "./accounting.service";
import { applyStockDecrease, applyStockIncrease } from "./inventory.service";

export async function listFormulas(tenantId: string) {
  return prisma.colorFormula.findMany({
    where: { tenantId },
    orderBy: [{ code: "asc" }, { version: "desc" }],
    include: {
      baseItem: { select: { id: true, code: true, name: true, baseUnit: { select: { symbol: true } } } },
      outputItem: { select: { id: true, code: true, name: true, baseUnit: { select: { symbol: true } } } },
      lines: {
        orderBy: { lineNumber: "asc" },
        include: {
          colorantItem: { select: { id: true, code: true, name: true, baseUnit: { select: { symbol: true } } } },
        },
      },
    },
  });
}

export async function createFormula(
  tenantId: string,
  userId: string,
  input: {
    code: string;
    name: string;
    baseItemId: string;
    outputItemId: string;
    baseQuantity: string | number;
    outputQuantity: string | number;
    lines: Array<{ colorantItemId: string; quantityMl: string | number }>;
  },
) {
  if (!input.lines || input.lines.length === 0) {
    throw new AppError("يجب إضافة صبغة تلوين واحدة على الأقل في التركيبة", 400, "EMPTY_LINES");
  }
  return prisma.$transaction(async (tx) => {
    const formula = await tx.colorFormula.create({
      data: {
        tenantId,
        code: input.code.trim().toUpperCase(),
        name: input.name.trim(),
        baseItemId: input.baseItemId,
        outputItemId: input.outputItemId,
        baseQuantity: roundQuantity(input.baseQuantity),
        outputQuantity: roundQuantity(input.outputQuantity),
        version: 1,
        isActive: true,
        lines: {
          create: input.lines.map((l, idx) => ({
            tenantId,
            colorantItemId: l.colorantItemId,
            quantityMl: roundQuantity(l.quantityMl),
            lineNumber: idx + 1,
          })),
        },
      },
      include: {
        baseItem: { select: { id: true, name: true } },
        outputItem: { select: { id: true, name: true } },
        lines: { include: { colorantItem: { select: { id: true, name: true } } } },
      },
    });
    await logAudit(
      {
        tenantId,
        userId,
        action: "CREATE_COLOR_FORMULA",
        entityType: "ColorFormula",
        entityId: formula.id,
        newValue: { code: formula.code, name: formula.name },
      },
      tx,
    );
    return formula;
  });
}

export async function deleteFormula(
  tenantId: string,
  userId: string,
  id: string,
  reason: string,
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.colorFormula.findUnique({
      where: { tenantId_id: { tenantId, id } },
      include: { _count: { select: { orders: true } } },
    });
    if (!existing) throw new AppError("التركيبة غير موجودة", 404, "NOT_FOUND");
    if (existing._count.orders > 0) {
      await tx.colorFormula.update({
        where: { tenantId_id: { tenantId, id } },
        data: { isActive: false },
      });
      await logAudit(
        {
          tenantId,
          userId,
          action: "DEACTIVATE_COLOR_FORMULA",
          entityType: "ColorFormula",
          entityId: id,
          reason,
        },
        tx,
      );
      return { deactivated: true };
    }
    await tx.colorFormulaLine.deleteMany({ where: { tenantId, formulaId: id } });
    await tx.colorFormula.delete({ where: { tenantId_id: { tenantId, id } } });
    await logAudit(
      {
        tenantId,
        userId,
        action: "DELETE_COLOR_FORMULA",
        entityType: "ColorFormula",
        entityId: id,
        reason,
        oldValue: { code: existing.code, name: existing.name },
      },
      tx,
    );
    return { deleted: true };
  });
}

export async function executeMixingOrder(
  tenantId: string,
  userId: string,
  input: {
    branchId: string;
    warehouseId: string;
    formulaId: string;
    batchMultiplier: string | number;
    orderDate?: string;
    notes?: string | null;
  },
) {
  const multiplier = toDecimal(input.batchMultiplier);
  if (multiplier.lte(0)) {
    throw new AppError("عدد الدفعات (المضاعف) يجب أن يكون أكبر من صفر", 400, "INVALID_MULTIPLIER");
  }

  return prisma.$transaction(async (tx) => {
    const [wh, formula] = await Promise.all([
      tx.warehouse.findUnique({ where: { tenantId_id: { tenantId, id: input.warehouseId } } }),
      tx.colorFormula.findUnique({
        where: { tenantId_id: { tenantId, id: input.formulaId } },
        include: {
          baseItem: true,
          outputItem: true,
          lines: { include: { colorantItem: true }, orderBy: { lineNumber: "asc" } },
        },
      }),
    ]);
    if (!wh) throw new AppError("المخزن غير موجود", 404, "NOT_FOUND");
    if (!formula) throw new AppError("تركيبة الألوان غير موجودة", 404, "NOT_FOUND");

    const orderDate = input.orderDate ? new Date(input.orderDate) : new Date();
    const orderNumber = await nextMixingOrderNumber(tx, tenantId);

    const baseQty = roundQuantity(multiplyDecimal(formula.baseQuantity.toString(), multiplier));
    const outputQty = roundQuantity(multiplyDecimal(formula.outputQuantity.toString(), multiplier));

    // Deduct base paint
    const baseDec = await applyStockDecrease(tx, {
      tenantId,
      branchId: wh.branchId,
      warehouseId: wh.id,
      itemId: formula.baseItemId,
      quantityBase: baseQty,
      movementType: StockMovementType.MIXING_CONSUMPTION,
      documentType: "MIXING_ORDER",
      reason: `أمر تلوين ${orderNumber} - سحب بيز`,
      movementDate: orderDate,
      userId,
    });

    let totalCost = baseDec.totalCost;
    const creditByAccount = new Map<string, ReturnType<typeof toDecimal>>();
    creditByAccount.set(
      formula.baseItem.inventoryAccountId,
      addDecimal(creditByAccount.get(formula.baseItem.inventoryAccountId) ?? 0, baseDec.totalCost),
    );

    const orderLines: Array<{
      itemId: string;
      batchId: string | null;
      lineNumber: number;
      quantity: typeof baseQty;
      unitCost: typeof baseDec.unitCost;
      totalCost: typeof baseDec.totalCost;
    }> = [
      {
        itemId: formula.baseItemId,
        batchId: baseDec.batchId,
        lineNumber: 1,
        quantity: baseQty,
        unitCost: baseDec.unitCost,
        totalCost: baseDec.totalCost,
      },
    ];

    // Deduct colorants (in ml)
    for (let i = 0; i < formula.lines.length; i += 1) {
      const fl = formula.lines[i];
      const clrQty = roundQuantity(multiplyDecimal(fl.quantityMl.toString(), multiplier));
      const clrDec = await applyStockDecrease(tx, {
        tenantId,
        branchId: wh.branchId,
        warehouseId: wh.id,
        itemId: fl.colorantItemId,
        quantityBase: clrQty,
        movementType: StockMovementType.MIXING_CONSUMPTION,
        documentType: "MIXING_ORDER",
        reason: `أمر تلوين ${orderNumber} - سحب صبغة ${fl.colorantItem.name}`,
        movementDate: orderDate,
        userId,
      });
      totalCost = addDecimal(totalCost, clrDec.totalCost);
      const prev = creditByAccount.get(fl.colorantItem.inventoryAccountId) ?? toDecimal(0);
      creditByAccount.set(fl.colorantItem.inventoryAccountId, addDecimal(prev, clrDec.totalCost));
      orderLines.push({
        itemId: fl.colorantItemId,
        batchId: clrDec.batchId,
        lineNumber: i + 2,
        quantity: clrQty,
        unitCost: clrDec.unitCost,
        totalCost: clrDec.totalCost,
      });
    }

    totalCost = roundMoney(totalCost);
    const unitCost = roundMoney(divideDecimal(totalCost, outputQty));

    // Add finished mixed paint batch to stock
    const outInc = await applyStockIncrease(tx, {
      tenantId,
      branchId: wh.branchId,
      warehouseId: wh.id,
      itemId: formula.outputItemId,
      batchNumber: orderNumber,
      quantityBase: outputQty,
      unitCost,
      movementType: StockMovementType.MIXING_OUTPUT,
      documentType: "MIXING_ORDER",
      reason: `إنتاج أمر تلوين ${orderNumber} - ${formula.name}`,
      movementDate: orderDate,
      userId,
    });

    // Post balanced journal entry
    let journalEntryId: string | null = null;
    if (totalCost.gt(0)) {
      const jLines = [
        {
          accountId: formula.outputItem.inventoryAccountId,
          debit: totalCost.toString(),
          credit: "0",
          description: `إنتاج تلوين ${orderNumber} - ${formula.outputItem.name}`,
        },
        ...Array.from(creditByAccount.entries()).map(([accountId, amt]) => ({
          accountId,
          debit: "0",
          credit: roundMoney(amt).toString(),
          description: `استهلاك خامات تلوين ${orderNumber}`,
        })),
      ];
      const je = await createAndPostJournalEntry(tx, {
        tenantId,
        branchId: wh.branchId,
        userId,
        entryDate: orderDate,
        description: `أمر تلوين رقم ${orderNumber} (${formula.name})`,
        lines: jLines,
      });
      journalEntryId = je.id;
    }

    const order = await tx.colorMixingOrder.create({
      data: {
        tenantId,
        branchId: wh.branchId,
        warehouseId: wh.id,
        formulaId: formula.id,
        outputBatchId: outInc.batchId,
        createdById: userId,
        journalEntryId,
        orderNumber,
        status: MixingOrderStatus.COMPLETED,
        orderDate,
        outputQuantity: outputQty,
        actualUnitCost: unitCost,
        actualTotalCost: totalCost,
        notes: input.notes?.trim() || null,
        completedAt: new Date(),
        lines: {
          create: orderLines.map((l) => ({
            tenantId,
            itemId: l.itemId,
            batchId: l.batchId,
            lineNumber: l.lineNumber,
            quantity: l.quantity,
            unitCost: l.unitCost,
            totalCost: l.totalCost,
          })),
        },
      },
      include: {
        formula: { select: { id: true, code: true, name: true, outputItem: { select: { id: true, name: true } } } },
        warehouse: { select: { id: true, name: true } },
        journalEntry: { select: { id: true, entryNumber: true } },
        lines: { include: { item: { select: { id: true, code: true, name: true, baseUnit: { select: { symbol: true } } } } } },
      },
    });

    await logAudit(
      {
        tenantId,
        userId,
        action: "EXECUTE_MIXING_ORDER",
        entityType: "ColorMixingOrder",
        entityId: order.id,
        newValue: {
          orderNumber,
          formula: formula.name,
          outputQty: outputQty.toString(),
          totalCost: totalCost.toString(),
        },
      },
      tx,
    );

    return order;
  });
}

export async function listMixingOrders(
  tenantId: string,
  filters?: { fromDate?: string; toDate?: string; warehouseId?: string },
) {
  return prisma.colorMixingOrder.findMany({
    where: {
      tenantId,
      ...(filters?.warehouseId ? { warehouseId: filters.warehouseId } : {}),
      ...(filters?.fromDate || filters?.toDate
        ? {
            orderDate: {
              ...(filters.fromDate ? { gte: new Date(filters.fromDate) } : {}),
              ...(filters.toDate ? { lte: new Date(`${filters.toDate}T23:59:59.999Z`) } : {}),
            },
          }
        : {}),
    },
    orderBy: [{ orderDate: "desc" }, { createdAt: "desc" }],
    take: 200,
    include: {
      formula: {
        select: {
          id: true,
          code: true,
          name: true,
          outputItem: { select: { id: true, name: true, baseUnit: { select: { symbol: true } } } },
        },
      },
      warehouse: { select: { id: true, name: true } },
      createdBy: { select: { id: true, name: true } },
      journalEntry: { select: { id: true, entryNumber: true } },
      lines: {
        orderBy: { lineNumber: "asc" },
        include: {
          item: { select: { id: true, code: true, name: true, baseUnit: { select: { symbol: true } } } },
        },
      },
    },
  });
}

export async function cancelMixingOrder(
  tenantId: string,
  userId: string,
  id: string,
  reason: string,
) {
  return prisma.$transaction(async (tx) => {
    const order = await tx.colorMixingOrder.findUnique({
      where: { tenantId_id: { tenantId, id } },
      include: { formula: true, lines: true },
    });
    if (!order) throw new AppError("أمر التلوين غير موجود", 404, "NOT_FOUND");
    if (order.status === MixingOrderStatus.CANCELLED) {
      throw new AppError("أمر التلوين ملغى بالفعل", 400, "ALREADY_CANCELLED");
    }

    // Reverse output stock
    if (order.formula) {
      await applyStockDecrease(tx, {
        tenantId,
        branchId: order.branchId,
        warehouseId: order.warehouseId,
        itemId: order.formula.outputItemId,
        batchId: order.outputBatchId,
        quantityBase: order.outputQuantity,
        movementType: StockMovementType.ADJUSTMENT,
        documentType: "MIXING_REVERSAL",
        documentId: order.id,
        reason: `إلغاء أمر تلوين ${order.orderNumber}: ${reason}`,
        userId,
        allowNegative: true,
      });
    }

    // Return consumed raw materials
    for (const line of order.lines) {
      await applyStockIncrease(tx, {
        tenantId,
        branchId: order.branchId,
        warehouseId: order.warehouseId,
        itemId: line.itemId,
        batchId: line.batchId,
        quantityBase: line.quantity,
        unitCost: line.unitCost,
        movementType: StockMovementType.ADJUSTMENT,
        documentType: "MIXING_REVERSAL",
        documentId: order.id,
        reason: `رد خامات أمر تلوين ملغى ${order.orderNumber}`,
        userId,
      });
    }

    if (order.journalEntryId) {
      await reverseJournalEntryInTx(tx, tenantId, userId, order.journalEntryId, reason);
    }

    const updated = await tx.colorMixingOrder.update({
      where: { tenantId_id: { tenantId, id } },
      data: { status: MixingOrderStatus.CANCELLED },
    });

    await logAudit(
      {
        tenantId,
        userId,
        action: "CANCEL_MIXING_ORDER",
        entityType: "ColorMixingOrder",
        entityId: id,
        reason,
        oldValue: { status: order.status },
        newValue: { status: MixingOrderStatus.CANCELLED },
      },
      tx,
    );

    return updated;
  });
}
