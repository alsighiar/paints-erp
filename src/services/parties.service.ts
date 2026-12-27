import { InvoiceStatus, InvoiceType, PartyType, PriceTier, VoucherStatus, VoucherType } from "@/app/generated/prisma/client";
import { AppError } from "@/src/lib/api-helpers";
import { logAudit } from "@/src/lib/audit";
import { prisma } from "@/src/lib/db";
import { addDecimal, roundMoney, subtractDecimal, toDecimal } from "@/src/lib/decimal";
import { getSystemAccount } from "./accounting.service";

export async function listParties(
  tenantId: string,
  filters?: { type?: PartyType; search?: string },
) {
  const q = filters?.search?.trim();
  const parties = await prisma.party.findMany({
    where: {
      tenantId,
      ...(filters?.type
        ? filters.type === PartyType.CUSTOMER
          ? { type: { in: [PartyType.CUSTOMER, PartyType.BOTH] } }
          : filters.type === PartyType.SUPPLIER
            ? { type: { in: [PartyType.SUPPLIER, PartyType.BOTH] } }
            : { type: filters.type }
        : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { code: { contains: q, mode: "insensitive" } },
              { phone: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    orderBy: { code: "asc" },
    include: {
      invoices: {
        where: { status: InvoiceStatus.POSTED },
        select: { type: true, total: true },
      },
      vouchers: {
        where: { status: VoucherStatus.POSTED },
        select: { type: true, amount: true },
      },
    },
  });

  return parties.map(({ invoices, vouchers, ...party }) => {
    let balance = toDecimal(party.openingBalance.toString());
    // Convention: positive = customer owes us; for pure supplier, positive = we owe supplier
    const isSupplierOnly = party.type === PartyType.SUPPLIER;
    for (const inv of invoices) {
      const t = toDecimal(inv.total.toString());
      if (isSupplierOnly) {
        if (inv.type === InvoiceType.PURCHASE) balance = addDecimal(balance, t);
        if (inv.type === InvoiceType.PURCHASE_RETURN) balance = subtractDecimal(balance, t);
      } else {
        if (inv.type === InvoiceType.SALES) balance = addDecimal(balance, t);
        if (inv.type === InvoiceType.SALES_RETURN) balance = subtractDecimal(balance, t);
        if (inv.type === InvoiceType.PURCHASE) balance = subtractDecimal(balance, t);
        if (inv.type === InvoiceType.PURCHASE_RETURN) balance = addDecimal(balance, t);
      }
    }
    for (const v of vouchers) {
      const amt = toDecimal(v.amount.toString());
      if (isSupplierOnly) {
        if (v.type === VoucherType.PAYMENT) balance = subtractDecimal(balance, amt);
        if (v.type === VoucherType.RECEIPT) balance = addDecimal(balance, amt);
      } else {
        if (v.type === VoucherType.RECEIPT) balance = subtractDecimal(balance, amt);
        if (v.type === VoucherType.PAYMENT) balance = addDecimal(balance, amt);
      }
    }
    return {
      ...party,
      currentBalance: roundMoney(balance).toString(),
    };
  });
}

export async function createParty(
  tenantId: string,
  userId: string,
  input: {
    code: string;
    name: string;
    type: PartyType;
    phone?: string | null;
    email?: string | null;
    address?: string | null;
    taxNumber?: string | null;
    creditLimit?: string | number;
    openingBalance?: string | number;
    defaultPriceTier?: PriceTier;
  },
) {
  return prisma.$transaction(async (tx) => {
    const arAcc = await getSystemAccount(tx, tenantId, "1201");
    const apAcc = await getSystemAccount(tx, tenantId, "2101");

    const party = await tx.party.create({
      data: {
        tenantId,
        code: input.code.trim().toUpperCase(),
        name: input.name.trim(),
        type: input.type,
        phone: input.phone?.trim() || null,
        email: input.email?.trim() || null,
        address: input.address?.trim() || null,
        taxNumber: input.taxNumber?.trim() || null,
        creditLimit: roundMoney(input.creditLimit ?? 0),
        openingBalance: roundMoney(input.openingBalance ?? 0),
        openingBalanceDate: new Date(),
        defaultPriceTier: input.defaultPriceTier ?? PriceTier.RETAIL,
        receivableAccountId: input.type !== PartyType.SUPPLIER ? arAcc.id : null,
        payableAccountId: input.type !== PartyType.CUSTOMER ? apAcc.id : null,
      },
    });

    await logAudit(
      {
        tenantId,
        userId,
        action: "CREATE_PARTY",
        entityType: "Party",
        entityId: party.id,
        newValue: { code: party.code, name: party.name, type: party.type },
      },
      tx,
    );
    return party;
  });
}

export async function updateParty(
  tenantId: string,
  userId: string,
  id: string,
  input: {
    name?: string;
    type?: PartyType;
    phone?: string | null;
    email?: string | null;
    address?: string | null;
    taxNumber?: string | null;
    creditLimit?: string | number;
    openingBalance?: string | number;
    defaultPriceTier?: PriceTier;
    isActive?: boolean;
  },
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.party.findUnique({ where: { tenantId_id: { tenantId, id } } });
    if (!existing) throw new AppError("الطرف غير موجود", 404, "NOT_FOUND");
    const updated = await tx.party.update({
      where: { tenantId_id: { tenantId, id } },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.type !== undefined ? { type: input.type } : {}),
        ...(input.phone !== undefined ? { phone: input.phone?.trim() || null } : {}),
        ...(input.email !== undefined ? { email: input.email?.trim() || null } : {}),
        ...(input.address !== undefined ? { address: input.address?.trim() || null } : {}),
        ...(input.taxNumber !== undefined ? { taxNumber: input.taxNumber?.trim() || null } : {}),
        ...(input.creditLimit !== undefined ? { creditLimit: roundMoney(input.creditLimit) } : {}),
        ...(input.openingBalance !== undefined ? { openingBalance: roundMoney(input.openingBalance) } : {}),
        ...(input.defaultPriceTier !== undefined ? { defaultPriceTier: input.defaultPriceTier } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });
    await logAudit(
      {
        tenantId,
        userId,
        action: "UPDATE_PARTY",
        entityType: "Party",
        entityId: id,
        oldValue: { name: existing.name, creditLimit: existing.creditLimit.toString() },
        newValue: { name: updated.name, creditLimit: updated.creditLimit.toString() },
      },
      tx,
    );
    return updated;
  });
}

export async function deleteParty(
  tenantId: string,
  userId: string,
  id: string,
  reason: string,
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.party.findUnique({
      where: { tenantId_id: { tenantId, id } },
      include: { _count: { select: { invoices: true, vouchers: true, journalLines: true } } },
    });
    if (!existing) throw new AppError("الطرف غير موجود", 404, "NOT_FOUND");
    if (existing._count.invoices > 0 || existing._count.vouchers > 0 || existing._count.journalLines > 0) {
      await tx.party.update({
        where: { tenantId_id: { tenantId, id } },
        data: { isActive: false },
      });
      await logAudit(
        {
          tenantId,
          userId,
          action: "DEACTIVATE_PARTY",
          entityType: "Party",
          entityId: id,
          reason,
          oldValue: { isActive: true },
          newValue: { isActive: false },
        },
        tx,
      );
      return { deactivated: true };
    }
    await tx.party.delete({ where: { tenantId_id: { tenantId, id } } });
    await logAudit(
      {
        tenantId,
        userId,
        action: "DELETE_PARTY",
        entityType: "Party",
        entityId: id,
        reason,
        oldValue: { code: existing.code, name: existing.name },
      },
      tx,
    );
    return { deleted: true };
  });
}
