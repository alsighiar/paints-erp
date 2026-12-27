import {
  ItemType,
  PriceTier,
  Prisma,
  StockMovementType,
  WarehouseType,
} from "@/app/generated/prisma/client";
import { AppError } from "@/src/lib/api-helpers";
import { logAudit } from "@/src/lib/audit";
import { prisma } from "@/src/lib/db";
import {
  addDecimal,
  multiplyDecimal,
  roundMoney,
  roundQuantity,
  subtractDecimal,
  toDecimal,
  weightedAverageCost,
  type DecimalInput,
} from "@/src/lib/decimal";
import { nextMovementNumber } from "@/src/lib/sequences";
import { createAndPostJournalEntry, getSystemAccount } from "./accounting.service";

type Tx = Prisma.TransactionClient;

export async function getOrCreateBatch(
  tx: Tx,
  tenantId: string,
  itemId: string,
  batchNumber = "GENERAL",
) {
  return tx.batch.upsert({
    where: {
      tenantId_itemId_batchNumber: { tenantId, itemId, batchNumber },
    },
    update: {},
    create: {
      tenantId,
      itemId,
      batchNumber,
    },
  });
}

export async function applyStockIncrease(
  tx: Tx,
  params: {
    tenantId: string;
    branchId: string;
    warehouseId: string;
    itemId: string;
    batchId?: string | null;
    batchNumber?: string;
    quantityBase: DecimalInput;
    unitCost: DecimalInput;
    movementType: StockMovementType;
    documentType?: string;
    documentId?: string;
    reason?: string;
    movementDate?: Date;
    userId: string;
  },
) {
  const qty = roundQuantity(params.quantityBase);
  if (qty.lte(0)) {
    throw new AppError("الكمية يجب أن تكون أكبر من صفر", 400, "INVALID_QUANTITY");
  }
  const incomingCost = roundMoney(params.unitCost);
  if (incomingCost.isNegative()) {
    throw new AppError("التكلفة لا يمكن أن تكون سالبة", 400, "INVALID_COST");
  }

  const batch = params.batchId
    ? { id: params.batchId }
    : await getOrCreateBatch(tx, params.tenantId, params.itemId, params.batchNumber ?? "GENERAL");

  const currentVal = await tx.inventoryValuation.findUnique({
    where: {
      tenantId_warehouseId_itemId: {
        tenantId: params.tenantId,
        warehouseId: params.warehouseId,
        itemId: params.itemId,
      },
    },
  });

  const curQty = currentVal ? toDecimal(currentVal.quantityOnHand.toString()) : toDecimal(0);
  const curWac = currentVal ? toDecimal(currentVal.weightedAverageCost.toString()) : toDecimal(0);
  const safeCurQty = curQty.isNegative() ? toDecimal(0) : curQty;
  const newWac = roundMoney(weightedAverageCost(safeCurQty, curWac, qty, incomingCost));
  const newQty = roundQuantity(addDecimal(curQty, qty));
  const newValue = roundMoney(multiplyDecimal(newQty, newWac));

  await tx.inventoryBalance.upsert({
    where: {
      tenantId_warehouseId_itemId_batchId: {
        tenantId: params.tenantId,
        warehouseId: params.warehouseId,
        itemId: params.itemId,
        batchId: batch.id,
      },
    },
    update: { quantity: { increment: qty } },
    create: {
      tenantId: params.tenantId,
      warehouseId: params.warehouseId,
      itemId: params.itemId,
      batchId: batch.id,
      quantity: qty,
    },
  });

  await tx.inventoryValuation.upsert({
    where: {
      tenantId_warehouseId_itemId: {
        tenantId: params.tenantId,
        warehouseId: params.warehouseId,
        itemId: params.itemId,
      },
    },
    update: {
      quantityOnHand: newQty,
      weightedAverageCost: newWac,
      inventoryValue: newValue,
    },
    create: {
      tenantId: params.tenantId,
      warehouseId: params.warehouseId,
      itemId: params.itemId,
      quantityOnHand: newQty,
      weightedAverageCost: newWac,
      inventoryValue: newValue,
    },
  });

  const totalCost = roundMoney(multiplyDecimal(qty, incomingCost));
  const movementNumber = await nextMovementNumber(tx, params.tenantId);

  const movement = await tx.stockMovement.create({
    data: {
      tenantId: params.tenantId,
      branchId: params.branchId,
      itemId: params.itemId,
      batchId: batch.id,
      destinationWarehouseId: params.warehouseId,
      movementType: params.movementType,
      documentType: params.documentType ?? null,
      documentId: params.documentId ?? null,
      movementNumber,
      movementDate: params.movementDate ?? new Date(),
      quantity: qty,
      unitCost: incomingCost,
      totalCost,
      reason: params.reason ?? null,
      createdById: params.userId,
    },
  });

  return { movement, unitCost: incomingCost, totalCost, newWac, newQty, batchId: batch.id };
}

export async function applyStockDecrease(
  tx: Tx,
  params: {
    tenantId: string;
    branchId: string;
    warehouseId: string;
    itemId: string;
    batchId?: string | null;
    quantityBase: DecimalInput;
    movementType: StockMovementType;
    documentType?: string;
    documentId?: string;
    reason?: string;
    movementDate?: Date;
    userId: string;
    allowNegative?: boolean;
  },
) {
  const qty = roundQuantity(params.quantityBase);
  if (qty.lte(0)) {
    throw new AppError("الكمية يجب أن تكون أكبر من صفر", 400, "INVALID_QUANTITY");
  }

  const currentVal = await tx.inventoryValuation.findUnique({
    where: {
      tenantId_warehouseId_itemId: {
        tenantId: params.tenantId,
        warehouseId: params.warehouseId,
        itemId: params.itemId,
      },
    },
  });

  const curQty = currentVal ? toDecimal(currentVal.quantityOnHand.toString()) : toDecimal(0);
  const wac = currentVal ? toDecimal(currentVal.weightedAverageCost.toString()) : toDecimal(0);

  if (!params.allowNegative && curQty.lt(qty)) {
    const item = await tx.item.findUnique({
      where: { tenantId_id: { tenantId: params.tenantId, id: params.itemId } },
      select: { name: true, code: true },
    });
    throw new AppError(
      `الرصيد غير كافٍ للصنف "${item?.name ?? params.itemId}" (المتاح: ${curQty.toString()}، المطلوب: ${qty.toString()})`,
      400,
      "INSUFFICIENT_STOCK",
    );
  }

  // Deduct from specific batch or FIFO across batches
  let usedBatchId = params.batchId ?? null;
  if (params.batchId) {
    const bal = await tx.inventoryBalance.findUnique({
      where: {
        tenantId_warehouseId_itemId_batchId: {
          tenantId: params.tenantId,
          warehouseId: params.warehouseId,
          itemId: params.itemId,
          batchId: params.batchId,
        },
      },
    });
    if (!bal) {
      await tx.inventoryBalance.create({
        data: {
          tenantId: params.tenantId,
          warehouseId: params.warehouseId,
          itemId: params.itemId,
          batchId: params.batchId,
          quantity: qty.negated(),
        },
      });
    } else {
      await tx.inventoryBalance.update({
        where: { id: bal.id },
        data: { quantity: { decrement: qty } },
      });
    }
  } else {
    let remaining = qty;
    const balances = await tx.inventoryBalance.findMany({
      where: {
        tenantId: params.tenantId,
        warehouseId: params.warehouseId,
        itemId: params.itemId,
        quantity: { gt: 0 },
      },
      orderBy: { updatedAt: "asc" },
    });
    for (const bal of balances) {
      if (remaining.lte(0)) break;
      const avail = toDecimal(bal.quantity.toString());
      const take = avail.lt(remaining) ? avail : remaining;
      await tx.inventoryBalance.update({
        where: { id: bal.id },
        data: { quantity: { decrement: take } },
      });
      if (!usedBatchId) usedBatchId = bal.batchId;
      remaining = subtractDecimal(remaining, take);
    }
    if (remaining.gt(0) && params.allowNegative) {
      const defBatch = await getOrCreateBatch(tx, params.tenantId, params.itemId);
      usedBatchId = usedBatchId ?? defBatch.id;
      await tx.inventoryBalance.upsert({
        where: {
          tenantId_warehouseId_itemId_batchId: {
            tenantId: params.tenantId,
            warehouseId: params.warehouseId,
            itemId: params.itemId,
            batchId: defBatch.id,
          },
        },
        update: { quantity: { decrement: remaining } },
        create: {
          tenantId: params.tenantId,
          warehouseId: params.warehouseId,
          itemId: params.itemId,
          batchId: defBatch.id,
          quantity: remaining.negated(),
        },
      });
    }
  }

  const newQty = roundQuantity(subtractDecimal(curQty, qty));
  const newValue = roundMoney(multiplyDecimal(newQty, wac));

  await tx.inventoryValuation.upsert({
    where: {
      tenantId_warehouseId_itemId: {
        tenantId: params.tenantId,
        warehouseId: params.warehouseId,
        itemId: params.itemId,
      },
    },
    update: {
      quantityOnHand: newQty,
      inventoryValue: newValue,
    },
    create: {
      tenantId: params.tenantId,
      warehouseId: params.warehouseId,
      itemId: params.itemId,
      quantityOnHand: newQty,
      weightedAverageCost: wac,
      inventoryValue: newValue,
    },
  });

  const totalCost = roundMoney(multiplyDecimal(qty, wac));
  const movementNumber = await nextMovementNumber(tx, params.tenantId);

  const movement = await tx.stockMovement.create({
    data: {
      tenantId: params.tenantId,
      branchId: params.branchId,
      itemId: params.itemId,
      batchId: usedBatchId,
      sourceWarehouseId: params.warehouseId,
      movementType: params.movementType,
      documentType: params.documentType ?? null,
      documentId: params.documentId ?? null,
      movementNumber,
      movementDate: params.movementDate ?? new Date(),
      quantity: qty,
      unitCost: wac,
      totalCost,
      reason: params.reason ?? null,
      createdById: params.userId,
    },
  });

  return { movement, unitCost: wac, totalCost, newQty, batchId: usedBatchId };
}

export async function listWarehouses(tenantId: string) {
  return prisma.warehouse.findMany({
    where: { tenantId },
    orderBy: { code: "asc" },
    include: { branch: { select: { id: true, name: true, code: true } } },
  });
}

export async function createWarehouse(
  tenantId: string,
  userId: string,
  input: {
    branchId: string;
    code: string;
    name: string;
    type: WarehouseType;
    address?: string | null;
  },
) {
  return prisma.$transaction(async (tx) => {
    const wh = await tx.warehouse.create({
      data: {
        tenantId,
        branchId: input.branchId,
        code: input.code.trim().toUpperCase(),
        name: input.name.trim(),
        type: input.type,
        address: input.address?.trim() || null,
      },
    });
    await logAudit(
      {
        tenantId,
        userId,
        action: "CREATE_WAREHOUSE",
        entityType: "Warehouse",
        entityId: wh.id,
        newValue: { code: wh.code, name: wh.name, type: wh.type },
      },
      tx,
    );
    return wh;
  });
}

export async function updateWarehouse(
  tenantId: string,
  userId: string,
  id: string,
  input: { name?: string; type?: WarehouseType; address?: string | null; isActive?: boolean },
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.warehouse.findUnique({ where: { tenantId_id: { tenantId, id } } });
    if (!existing) throw new AppError("المخزن غير موجود", 404, "NOT_FOUND");
    const wh = await tx.warehouse.update({
      where: { tenantId_id: { tenantId, id } },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.type !== undefined ? { type: input.type } : {}),
        ...(input.address !== undefined ? { address: input.address?.trim() || null } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });
    await logAudit(
      {
        tenantId,
        userId,
        action: "UPDATE_WAREHOUSE",
        entityType: "Warehouse",
        entityId: id,
        oldValue: { name: existing.name, isActive: existing.isActive },
        newValue: { name: wh.name, isActive: wh.isActive },
      },
      tx,
    );
    return wh;
  });
}

export async function deleteWarehouse(
  tenantId: string,
  userId: string,
  id: string,
  reason: string,
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.warehouse.findUnique({
      where: { tenantId_id: { tenantId, id } },
      include: {
        _count: {
          select: {
            inventoryBalances: true,
            invoices: true,
            stockMovementsFrom: true,
            stockMovementsTo: true,
          },
        },
      },
    });
    if (!existing) throw new AppError("المخزن غير موجود", 404, "NOT_FOUND");
    const c = existing._count;
    if (c.inventoryBalances > 0 || c.invoices > 0 || c.stockMovementsFrom > 0 || c.stockMovementsTo > 0) {
      throw new AppError("لا يمكن حذف مخزن مرتبط بأرصدة أو فواتير أو حركات مخزنية", 400, "WAREHOUSE_IN_USE");
    }
    await tx.warehouse.delete({ where: { tenantId_id: { tenantId, id } } });
    await logAudit(
      {
        tenantId,
        userId,
        action: "DELETE_WAREHOUSE",
        entityType: "Warehouse",
        entityId: id,
        reason,
        oldValue: { code: existing.code, name: existing.name },
      },
      tx,
    );
    return { deleted: true };
  });
}

export async function listItems(
  tenantId: string,
  filters?: { search?: string; type?: ItemType; includeCosts?: boolean },
) {
  const q = filters?.search?.trim();
  const items = await prisma.item.findMany({
    where: {
      tenantId,
      ...(filters?.type ? { type: filters.type } : {}),
      ...(q
        ? {
            OR: [
              { code: { contains: q, mode: "insensitive" } },
              { barcode: { equals: q } },
              { barcode: { contains: q, mode: "insensitive" } },
              { name: { contains: q, mode: "insensitive" } },
              { itemUnits: { some: { barcode: { contains: q, mode: "insensitive" } } } },
            ],
          }
        : {}),
    },
    orderBy: { code: "asc" },
    include: {
      category: { select: { id: true, name: true } },
      baseUnit: { select: { id: true, name: true, symbol: true, code: true } },
      itemUnits: {
        include: { unit: { select: { id: true, name: true, symbol: true, code: true } } },
      },
      prices: {
        orderBy: { validFrom: "desc" },
        include: { priceList: { select: { id: true, name: true, tier: true } } },
      },
      inventoryValuations: {
        include: { warehouse: { select: { id: true, name: true, code: true } } },
      },
    },
  });

  if (filters?.includeCosts === false) {
    return items.map((item) => ({
      ...item,
      inventoryValuations: item.inventoryValuations.map((v) => ({
        ...v,
        weightedAverageCost: "0",
        inventoryValue: "0",
      })),
    }));
  }
  return items;
}

export async function createItem(
  tenantId: string,
  userId: string,
  input: {
    code: string;
    barcode?: string | null;
    name: string;
    description?: string | null;
    categoryId?: string | null;
    baseUnitId: string;
    type: ItemType;
    retailPrice?: string | number;
    wholesalePrice?: string | number;
    contractorPrice?: string | number;
    altUnits?: Array<{ unitId: string; conversionFactor: string | number; barcode?: string | null }>;
    openingStock?: { warehouseId: string; quantity: string | number; unitCost: string | number };
  },
) {
  return prisma.$transaction(async (tx) => {
    const isRaw = input.type === ItemType.PAINT_BASE || input.type === ItemType.COLORANT || input.type === ItemType.RAW_MATERIAL;
    const invAccount = await getSystemAccount(tx, tenantId, isRaw ? "1302" : "1301");
    const revAccount = await getSystemAccount(tx, tenantId, "4101");
    const cogsAccount = await getSystemAccount(tx, tenantId, "5101");

    const item = await tx.item.create({
      data: {
        tenantId,
        code: input.code.trim().toUpperCase(),
        barcode: input.barcode?.trim() || null,
        name: input.name.trim(),
        description: input.description?.trim() || null,
        categoryId: input.categoryId || null,
        baseUnitId: input.baseUnitId,
        inventoryAccountId: invAccount.id,
        revenueAccountId: revAccount.id,
        cogsAccountId: cogsAccount.id,
        type: input.type,
        isActive: true,
      },
    });

    await tx.itemUnit.create({
      data: {
        tenantId,
        itemId: item.id,
        unitId: input.baseUnitId,
        conversionFactor: toDecimal(1),
        isBaseUnit: true,
      },
    });

    for (const alt of input.altUnits ?? []) {
      if (alt.unitId === input.baseUnitId) continue;
      await tx.itemUnit.create({
        data: {
          tenantId,
          itemId: item.id,
          unitId: alt.unitId,
          barcode: alt.barcode?.trim() || null,
          conversionFactor: roundQuantity(alt.conversionFactor),
          isBaseUnit: false,
        },
      });
    }

    const priceEntries: Array<{ tier: PriceTier; price?: string | number }> = [
      { tier: PriceTier.RETAIL, price: input.retailPrice },
      { tier: PriceTier.WHOLESALE, price: input.wholesalePrice },
      { tier: PriceTier.CONTRACTOR, price: input.contractorPrice },
    ];
    for (const pe of priceEntries) {
      if (pe.price !== undefined && pe.price !== "" && toDecimal(pe.price).gte(0)) {
        const pl = await tx.priceList.findUnique({
          where: { tenantId_tier: { tenantId, tier: pe.tier } },
        });
        if (pl) {
          await tx.itemPrice.create({
            data: {
              tenantId,
              itemId: item.id,
              priceListId: pl.id,
              unitId: input.baseUnitId,
              unitPrice: roundMoney(pe.price),
            },
          });
        }
      }
    }

    if (
      input.openingStock &&
      input.openingStock.warehouseId &&
      toDecimal(input.openingStock.quantity).gt(0)
    ) {
      const wh = await tx.warehouse.findUnique({
        where: { tenantId_id: { tenantId, id: input.openingStock.warehouseId } },
      });
      if (!wh) throw new AppError("المخزن غير موجود", 404, "NOT_FOUND");
      const res = await applyStockIncrease(tx, {
        tenantId,
        branchId: wh.branchId,
        warehouseId: wh.id,
        itemId: item.id,
        batchNumber: "OPENING",
        quantityBase: input.openingStock.quantity,
        unitCost: input.openingStock.unitCost,
        movementType: StockMovementType.RECEIPT,
        documentType: "OPENING_BALANCE",
        documentId: item.id,
        reason: "رصيد افتتاحي عند إنشاء الصنف",
        userId,
      });
      if (res.totalCost.gt(0)) {
        const equityAcc = await getSystemAccount(tx, tenantId, "3201");
        await createAndPostJournalEntry(tx, {
          tenantId,
          branchId: wh.branchId,
          userId,
          entryDate: new Date(),
          description: `قيد رصيد افتتاحي للصنف ${item.name}`,
          lines: [
            { accountId: invAccount.id, debit: res.totalCost.toString(), credit: "0", description: item.name },
            { accountId: equityAcc.id, debit: "0", credit: res.totalCost.toString(), description: "أرصدة افتتاحية" },
          ],
        });
      }
    }

    await logAudit(
      {
        tenantId,
        userId,
        action: "CREATE_ITEM",
        entityType: "Item",
        entityId: item.id,
        newValue: { code: item.code, barcode: item.barcode, name: item.name, type: item.type },
      },
      tx,
    );

    return item;
  });
}

export async function updateItem(
  tenantId: string,
  userId: string,
  id: string,
  input: {
    barcode?: string | null;
    name?: string;
    description?: string | null;
    categoryId?: string | null;
    type?: ItemType;
    isActive?: boolean;
    retailPrice?: string | number;
    altUnits?: Array<{ unitId: string; conversionFactor: string | number; barcode?: string | null }>;
  },
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.item.findUnique({ where: { tenantId_id: { tenantId, id } } });
    if (!existing) throw new AppError("الصنف غير موجود", 404, "NOT_FOUND");

    const updated = await tx.item.update({
      where: { tenantId_id: { tenantId, id } },
      data: {
        ...(input.barcode !== undefined ? { barcode: input.barcode?.trim() || null } : {}),
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.description !== undefined ? { description: input.description?.trim() || null } : {}),
        ...(input.categoryId !== undefined ? { categoryId: input.categoryId || null } : {}),
        ...(input.type !== undefined ? { type: input.type } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });

    if (input.altUnits) {
      for (const alt of input.altUnits) {
        if (alt.unitId === existing.baseUnitId) continue;
        await tx.itemUnit.upsert({
          where: { tenantId_itemId_unitId: { tenantId, itemId: id, unitId: alt.unitId } },
          update: {
            conversionFactor: roundQuantity(alt.conversionFactor),
            barcode: alt.barcode?.trim() || null,
          },
          create: {
            tenantId,
            itemId: id,
            unitId: alt.unitId,
            conversionFactor: roundQuantity(alt.conversionFactor),
            barcode: alt.barcode?.trim() || null,
            isBaseUnit: false,
          },
        });
      }
    }

    if (input.retailPrice !== undefined && input.retailPrice !== "") {
      const pl = await tx.priceList.findUnique({
        where: { tenantId_tier: { tenantId, tier: PriceTier.RETAIL } },
      });
      if (pl) {
        await tx.itemPrice.create({
          data: {
            tenantId,
            itemId: id,
            priceListId: pl.id,
            unitId: existing.baseUnitId,
            unitPrice: roundMoney(input.retailPrice),
          },
        });
      }
    }

    await logAudit(
      {
        tenantId,
        userId,
        action: "UPDATE_ITEM",
        entityType: "Item",
        entityId: id,
        oldValue: { name: existing.name, barcode: existing.barcode, isActive: existing.isActive },
        newValue: { name: updated.name, barcode: updated.barcode, isActive: updated.isActive },
      },
      tx,
    );

    return updated;
  });
}

export async function deleteItem(
  tenantId: string,
  userId: string,
  id: string,
  reason: string,
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.item.findUnique({
      where: { tenantId_id: { tenantId, id } },
      include: {
        _count: { select: { invoiceLines: true, stockMovements: true, mixingOrderLines: true } },
      },
    });
    if (!existing) throw new AppError("الصنف غير موجود", 404, "NOT_FOUND");
    if (
      existing._count.invoiceLines > 0 ||
      existing._count.stockMovements > 0 ||
      existing._count.mixingOrderLines > 0
    ) {
      await tx.item.update({
        where: { tenantId_id: { tenantId, id } },
        data: { isActive: false },
      });
      await logAudit(
        {
          tenantId,
          userId,
          action: "DEACTIVATE_ITEM",
          entityType: "Item",
          entityId: id,
          reason,
          oldValue: { isActive: true, code: existing.code },
          newValue: { isActive: false },
        },
        tx,
      );
      return { deactivated: true };
    }

    await tx.itemPrice.deleteMany({ where: { tenantId, itemId: id } });
    await tx.itemUnit.deleteMany({ where: { tenantId, itemId: id } });
    await tx.item.delete({ where: { tenantId_id: { tenantId, id } } });
    await logAudit(
      {
        tenantId,
        userId,
        action: "DELETE_ITEM",
        entityType: "Item",
        entityId: id,
        reason,
        oldValue: { code: existing.code, name: existing.name },
      },
      tx,
    );
    return { deleted: true };
  });
}

export async function transferStock(
  tenantId: string,
  userId: string,
  input: {
    sourceWarehouseId: string;
    destinationWarehouseId: string;
    itemId: string;
    unitId?: string;
    quantity: string | number;
    reason: string;
  },
) {
  if (input.sourceWarehouseId === input.destinationWarehouseId) {
    throw new AppError("لا يمكن التحويل من المخزن إلى نفسه", 400, "SAME_WAREHOUSE");
  }
  return prisma.$transaction(async (tx) => {
    const [srcWh, dstWh, item] = await Promise.all([
      tx.warehouse.findUnique({ where: { tenantId_id: { tenantId, id: input.sourceWarehouseId } } }),
      tx.warehouse.findUnique({ where: { tenantId_id: { tenantId, id: input.destinationWarehouseId } } }),
      tx.item.findUnique({
        where: { tenantId_id: { tenantId, id: input.itemId } },
        include: { itemUnits: true },
      }),
    ]);
    if (!srcWh || !dstWh) throw new AppError("المخزن غير موجود", 404, "NOT_FOUND");
    if (!item) throw new AppError("الصنف غير موجود", 404, "NOT_FOUND");

    let factor = toDecimal(1);
    if (input.unitId && input.unitId !== item.baseUnitId) {
      const iu = item.itemUnits.find((u) => u.unitId === input.unitId);
      if (!iu) throw new AppError("وحدة القياس غير معرفة لهذا الصنف", 400, "INVALID_UNIT");
      factor = toDecimal(iu.conversionFactor.toString());
    }
    const qtyBase = roundQuantity(multiplyDecimal(input.quantity, factor));

    const dec = await applyStockDecrease(tx, {
      tenantId,
      branchId: srcWh.branchId,
      warehouseId: srcWh.id,
      itemId: item.id,
      quantityBase: qtyBase,
      movementType: StockMovementType.TRANSFER,
      documentType: "TRANSFER_OUT",
      reason: `تحويل إلى ${dstWh.name}: ${input.reason}`,
      userId,
    });

    const inc = await applyStockIncrease(tx, {
      tenantId,
      branchId: dstWh.branchId,
      warehouseId: dstWh.id,
      itemId: item.id,
      batchId: dec.batchId,
      quantityBase: qtyBase,
      unitCost: dec.unitCost,
      movementType: StockMovementType.TRANSFER,
      documentType: "TRANSFER_IN",
      documentId: dec.movement.id,
      reason: `تحويل من ${srcWh.name}: ${input.reason}`,
      userId,
    });

    await logAudit(
      {
        tenantId,
        userId,
        action: "STOCK_TRANSFER",
        entityType: "StockMovement",
        entityId: dec.movement.id,
        reason: input.reason,
        newValue: {
          item: item.name,
          from: srcWh.name,
          to: dstWh.name,
          qtyBase: qtyBase.toString(),
          unitCost: dec.unitCost.toString(),
        },
      },
      tx,
    );

    return { outMovement: dec.movement, inMovement: inc.movement };
  });
}

export async function adjustStockCount(
  tenantId: string,
  userId: string,
  input: {
    warehouseId: string;
    itemId: string;
    actualQuantityBase: string | number;
    unitCost?: string | number;
    reason: string;
  },
) {
  return prisma.$transaction(async (tx) => {
    const [wh, item, currentVal] = await Promise.all([
      tx.warehouse.findUnique({ where: { tenantId_id: { tenantId, id: input.warehouseId } } }),
      tx.item.findUnique({ where: { tenantId_id: { tenantId, id: input.itemId } } }),
      tx.inventoryValuation.findUnique({
        where: {
          tenantId_warehouseId_itemId: {
            tenantId,
            warehouseId: input.warehouseId,
            itemId: input.itemId,
          },
        },
      }),
    ]);
    if (!wh) throw new AppError("المخزن غير موجود", 404, "NOT_FOUND");
    if (!item) throw new AppError("الصنف غير موجود", 404, "NOT_FOUND");

    const curQty = currentVal ? toDecimal(currentVal.quantityOnHand.toString()) : toDecimal(0);
    const actualQty = roundQuantity(input.actualQuantityBase);
    if (actualQty.isNegative()) {
      throw new AppError("الكمية الفعلية لا يمكن أن تكون سالبة", 400, "INVALID_QUANTITY");
    }
    const diff = roundQuantity(subtractDecimal(actualQty, curQty));
    if (diff.isZero()) {
      throw new AppError("الكمية الفعلية مطابقة لرصيد النظام ولا توجد تسوية مطلوبة", 400, "NO_DIFFERENCE");
    }

    const adjAcc = await getSystemAccount(tx, tenantId, "5201");
    let movement;
    if (diff.gt(0)) {
      const cost = input.unitCost !== undefined && input.unitCost !== ""
        ? roundMoney(input.unitCost)
        : currentVal
          ? toDecimal(currentVal.weightedAverageCost.toString())
          : toDecimal(0);
      const res = await applyStockIncrease(tx, {
        tenantId,
        branchId: wh.branchId,
        warehouseId: wh.id,
        itemId: item.id,
        quantityBase: diff,
        unitCost: cost,
        movementType: StockMovementType.ADJUSTMENT,
        documentType: "STOCK_COUNT",
        reason: input.reason,
        userId,
      });
      movement = res.movement;
      if (res.totalCost.gt(0)) {
        await createAndPostJournalEntry(tx, {
          tenantId,
          branchId: wh.branchId,
          userId,
          entryDate: new Date(),
          description: `تسوية جرد بالزيادة - ${item.name} (${wh.name})`,
          lines: [
            { accountId: item.inventoryAccountId, debit: res.totalCost.toString(), credit: "0" },
            { accountId: adjAcc.id, debit: "0", credit: res.totalCost.toString() },
          ],
        });
      }
    } else {
      const res = await applyStockDecrease(tx, {
        tenantId,
        branchId: wh.branchId,
        warehouseId: wh.id,
        itemId: item.id,
        quantityBase: diff.abs(),
        movementType: StockMovementType.ADJUSTMENT,
        documentType: "STOCK_COUNT",
        reason: input.reason,
        userId,
      });
      movement = res.movement;
      if (res.totalCost.gt(0)) {
        await createAndPostJournalEntry(tx, {
          tenantId,
          branchId: wh.branchId,
          userId,
          entryDate: new Date(),
          description: `تسوية جرد بالعجز - ${item.name} (${wh.name})`,
          lines: [
            { accountId: adjAcc.id, debit: res.totalCost.toString(), credit: "0" },
            { accountId: item.inventoryAccountId, debit: "0", credit: res.totalCost.toString() },
          ],
        });
      }
    }

    await logAudit(
      {
        tenantId,
        userId,
        action: "STOCK_ADJUSTMENT",
        entityType: "StockMovement",
        entityId: movement.id,
        reason: input.reason,
        oldValue: { quantityOnHand: curQty.toString() },
        newValue: { quantityOnHand: actualQty.toString(), diff: diff.toString() },
      },
      tx,
    );

    return movement;
  });
}

export async function listStockMovements(
  tenantId: string,
  filters?: { warehouseId?: string; itemId?: string; fromDate?: string; toDate?: string },
) {
  return prisma.stockMovement.findMany({
    where: {
      tenantId,
      ...(filters?.itemId ? { itemId: filters.itemId } : {}),
      ...(filters?.warehouseId
        ? {
            OR: [
              { sourceWarehouseId: filters.warehouseId },
              { destinationWarehouseId: filters.warehouseId },
            ],
          }
        : {}),
      ...(filters?.fromDate || filters?.toDate
        ? {
            movementDate: {
              ...(filters.fromDate ? { gte: new Date(filters.fromDate) } : {}),
              ...(filters.toDate ? { lte: new Date(`${filters.toDate}T23:59:59.999Z`) } : {}),
            },
          }
        : {}),
    },
    orderBy: [{ movementDate: "desc" }, { createdAt: "desc" }],
    take: 200,
    include: {
      item: { select: { id: true, code: true, name: true, baseUnit: { select: { symbol: true } } } },
      sourceWarehouse: { select: { id: true, name: true } },
      destinationWarehouse: { select: { id: true, name: true } },
      createdBy: { select: { id: true, name: true } },
    },
  });
}
