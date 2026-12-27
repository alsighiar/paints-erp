import { UserRole } from "@/app/generated/prisma/client";
import { AppError } from "@/src/lib/api-helpers";
import { logAudit } from "@/src/lib/audit";
import { hashPassword, verifyPassword } from "@/src/lib/auth";
import { prisma } from "@/src/lib/db";
import { toDecimal } from "@/src/lib/decimal";

// -------- Dynamic Units --------
export async function listUnits(tenantId: string) {
  return prisma.unit.findMany({
    where: { tenantId },
    orderBy: { name: "asc" },
    include: { _count: { select: { baseItems: true, itemUnits: true, invoiceLines: true } } },
  });
}

export async function createUnit(
  tenantId: string,
  userId: string,
  input: { code: string; name: string; symbol: string },
) {
  return prisma.$transaction(async (tx) => {
    const unit = await tx.unit.create({
      data: {
        tenantId,
        code: input.code.trim().toUpperCase(),
        name: input.name.trim(),
        symbol: input.symbol.trim(),
      },
    });
    await logAudit(
      { tenantId, userId, action: "CREATE_UNIT", entityType: "Unit", entityId: unit.id, newValue: input },
      tx,
    );
    return unit;
  });
}

export async function updateUnit(
  tenantId: string,
  userId: string,
  id: string,
  input: { code?: string; name?: string; symbol?: string; isActive?: boolean },
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.unit.findUnique({ where: { tenantId_id: { tenantId, id } } });
    if (!existing) throw new AppError("وحدة القياس غير موجودة", 404, "NOT_FOUND");
    const unit = await tx.unit.update({
      where: { tenantId_id: { tenantId, id } },
      data: {
        ...(input.code !== undefined ? { code: input.code.trim().toUpperCase() } : {}),
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.symbol !== undefined ? { symbol: input.symbol.trim() } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });
    await logAudit(
      {
        tenantId,
        userId,
        action: "UPDATE_UNIT",
        entityType: "Unit",
        entityId: id,
        oldValue: { code: existing.code, name: existing.name, symbol: existing.symbol },
        newValue: { code: unit.code, name: unit.name, symbol: unit.symbol },
      },
      tx,
    );
    return unit;
  });
}

export async function deleteUnit(
  tenantId: string,
  userId: string,
  id: string,
  reason: string,
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.unit.findUnique({
      where: { tenantId_id: { tenantId, id } },
      include: { _count: { select: { baseItems: true, itemUnits: true, invoiceLines: true } } },
    });
    if (!existing) throw new AppError("وحدة القياس غير موجودة", 404, "NOT_FOUND");
    if (existing._count.baseItems > 0 || existing._count.itemUnits > 0 || existing._count.invoiceLines > 0) {
      throw new AppError("لا يمكن حذف وحدة قياس مستخدمة في أصناف أو فواتير", 400, "UNIT_IN_USE");
    }
    await tx.unit.delete({ where: { tenantId_id: { tenantId, id } } });
    await logAudit(
      {
        tenantId,
        userId,
        action: "DELETE_UNIT",
        entityType: "Unit",
        entityId: id,
        reason,
        oldValue: { code: existing.code, name: existing.name },
      },
      tx,
    );
    return { deleted: true };
  });
}

// -------- Categories --------
export async function listCategories(tenantId: string) {
  return prisma.itemCategory.findMany({
    where: { tenantId },
    orderBy: { code: "asc" },
  });
}

export async function createCategory(
  tenantId: string,
  userId: string,
  input: { code: string; name: string },
) {
  return prisma.$transaction(async (tx) => {
    const cat = await tx.itemCategory.create({
      data: { tenantId, code: input.code.trim().toUpperCase(), name: input.name.trim() },
    });
    await logAudit(
      { tenantId, userId, action: "CREATE_CATEGORY", entityType: "ItemCategory", entityId: cat.id, newValue: input },
      tx,
    );
    return cat;
  });
}

// -------- Tax Rates --------
export async function listTaxRates(tenantId: string) {
  return prisma.taxRate.findMany({ where: { tenantId }, orderBy: { code: "asc" } });
}

export async function createTaxRate(
  tenantId: string,
  userId: string,
  input: { code: string; name: string; rate: string | number },
) {
  const rate = toDecimal(input.rate).toDecimalPlaces(6);
  if (rate.isNegative() || rate.gt(100)) {
    throw new AppError("نسبة الضريبة يجب أن تكون بين 0 و 100", 400, "INVALID_TAX_RATE");
  }
  return prisma.$transaction(async (tx) => {
    const tr = await tx.taxRate.create({
      data: { tenantId, code: input.code.trim().toUpperCase(), name: input.name.trim(), rate },
    });
    await logAudit(
      { tenantId, userId, action: "CREATE_TAX_RATE", entityType: "TaxRate", entityId: tr.id, newValue: { code: tr.code, rate: rate.toString() } },
      tx,
    );
    return tr;
  });
}

// -------- Branches --------
export async function listBranches(tenantId: string) {
  return prisma.branch.findMany({ where: { tenantId }, orderBy: { code: "asc" } });
}

export async function createBranch(
  tenantId: string,
  userId: string,
  input: { code: string; name: string; address?: string | null; phone?: string | null },
) {
  return prisma.$transaction(async (tx) => {
    const branch = await tx.branch.create({
      data: {
        tenantId,
        code: input.code.trim().toUpperCase(),
        name: input.name.trim(),
        address: input.address?.trim() || null,
        phone: input.phone?.trim() || null,
      },
    });
    await logAudit(
      { tenantId, userId, action: "CREATE_BRANCH", entityType: "Branch", entityId: branch.id, newValue: input },
      tx,
    );
    return branch;
  });
}

// -------- Tenant Settings --------
export async function getTenantSettings(tenantId: string) {
  const settings = await prisma.tenantSettings.findUnique({
    where: { tenantId },
    select: {
      id: true,
      companyName: true,
      companyPhone: true,
      companyAddress: true,
      taxNumber: true,
      currencyCode: true,
      idleTimeoutMinutes: true,
      updatedAt: true,
    },
  });
  return settings;
}

export async function updateTenantSettings(
  tenantId: string,
  userId: string,
  input: {
    companyName?: string;
    companyPhone?: string | null;
    companyAddress?: string | null;
    taxNumber?: string | null;
    currencyCode?: string;
    idleTimeoutMinutes?: number;
  },
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.tenantSettings.findUnique({ where: { tenantId } });
    if (!existing) throw new AppError("إعدادات المنشأة غير موجودة", 404, "NOT_FOUND");
    const updated = await tx.tenantSettings.update({
      where: { tenantId },
      data: {
        ...(input.companyName !== undefined ? { companyName: input.companyName.trim() } : {}),
        ...(input.companyPhone !== undefined ? { companyPhone: input.companyPhone?.trim() || null } : {}),
        ...(input.companyAddress !== undefined ? { companyAddress: input.companyAddress?.trim() || null } : {}),
        ...(input.taxNumber !== undefined ? { taxNumber: input.taxNumber?.trim() || null } : {}),
        ...(input.currencyCode !== undefined ? { currencyCode: input.currencyCode.trim().toUpperCase() } : {}),
        ...(input.idleTimeoutMinutes !== undefined ? { idleTimeoutMinutes: input.idleTimeoutMinutes } : {}),
      },
      select: {
        id: true,
        companyName: true,
        companyPhone: true,
        companyAddress: true,
        taxNumber: true,
        currencyCode: true,
        idleTimeoutMinutes: true,
        updatedAt: true,
      },
    });
    await logAudit(
      {
        tenantId,
        userId,
        action: "UPDATE_TENANT_SETTINGS",
        entityType: "TenantSettings",
        entityId: updated.id,
        oldValue: { companyName: existing.companyName, idleTimeoutMinutes: existing.idleTimeoutMinutes },
        newValue: { companyName: updated.companyName, idleTimeoutMinutes: updated.idleTimeoutMinutes },
      },
      tx,
    );
    return updated;
  });
}

export async function changeDeletePassword(
  tenantId: string,
  userId: string,
  currentPassword: string,
  newPassword: string,
) {
  if (!newPassword || newPassword.length < 6) {
    throw new AppError("كلمة مرور الحذف الجديدة يجب أن تكون 6 أحرف على الأقل", 400, "WEAK_PASSWORD");
  }
  const settings = await prisma.tenantSettings.findUnique({ where: { tenantId } });
  if (!settings) throw new AppError("إعدادات المنشأة غير موجودة", 404, "NOT_FOUND");
  const ok = await verifyPassword(currentPassword, settings.deletePasswordHash);
  if (!ok) {
    throw new AppError("كلمة مرور الحذف الحالية غير صحيحة", 403, "INVALID_PASSWORD");
  }
  const newHash = await hashPassword(newPassword);
  await prisma.$transaction(async (tx) => {
    await tx.tenantSettings.update({
      where: { tenantId },
      data: { deletePasswordHash: newHash },
    });
    await logAudit(
      {
        tenantId,
        userId,
        action: "CHANGE_DELETE_PASSWORD",
        entityType: "TenantSettings",
        entityId: settings.id,
        reason: "تغيير كلمة مرور الحذف العالمية",
      },
      tx,
    );
  });
  return { changed: true };
}

// -------- Users --------
export async function listUsers(tenantId: string) {
  return prisma.user.findMany({
    where: { tenantId },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
      branchId: true,
      branch: { select: { id: true, name: true } },
      lastLoginAt: true,
      createdAt: true,
    },
  });
}

export async function createUser(
  tenantId: string,
  actorId: string,
  input: {
    name: string;
    email: string;
    password: string;
    role: UserRole;
    branchId?: string | null;
  },
) {
  const passwordHash = await hashPassword(input.password);
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        tenantId,
        branchId: input.branchId || null,
        name: input.name.trim(),
        email: input.email.trim().toLowerCase(),
        passwordHash,
        role: input.role,
        isActive: true,
      },
      select: { id: true, name: true, email: true, role: true, isActive: true, branchId: true },
    });
    await logAudit(
      {
        tenantId,
        userId: actorId,
        action: "CREATE_USER",
        entityType: "User",
        entityId: user.id,
        newValue: { name: user.name, email: user.email, role: user.role },
      },
      tx,
    );
    return user;
  });
}

export async function listAuditLogs(tenantId: string, limit = 100) {
  return prisma.auditLog.findMany({
    where: { tenantId },
    orderBy: { createdAt: "desc" },
    take: limit,
    include: { user: { select: { id: true, name: true, role: true } } },
  });
}
