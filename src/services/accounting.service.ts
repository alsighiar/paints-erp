import {
  AccountType,
  FiscalPeriodStatus,
  JournalEntryStatus,
  NormalBalance,
  Prisma,
} from "@/app/generated/prisma/client";
import { AppError } from "@/src/lib/api-helpers";
import { logAudit } from "@/src/lib/audit";
import { prisma } from "@/src/lib/db";
import { addDecimal, roundMoney, toDecimal } from "@/src/lib/decimal";
import { nextJournalNumber } from "@/src/lib/sequences";

type Tx = Prisma.TransactionClient;

export type JournalLineInput = {
  accountId: string;
  partyId?: string | null;
  description?: string | null;
  debit: string | number;
  credit: string | number;
};

export async function findOpenFiscalPeriod(
  tx: Tx,
  tenantId: string,
  entryDate: Date,
) {
  const period = await tx.fiscalPeriod.findFirst({
    where: {
      tenantId,
      startDate: { lte: entryDate },
      endDate: { gte: entryDate },
    },
    orderBy: { startDate: "desc" },
  });

  if (period && period.status === FiscalPeriodStatus.CLOSED) {
    throw new AppError(
      `الفترة المالية "${period.name}" مغلقة ولا يمكن الترحيل بها`,
      400,
      "FISCAL_PERIOD_CLOSED",
    );
  }

  return period;
}

export async function getSystemAccount(
  tx: Tx,
  tenantId: string,
  code: string,
) {
  const account = await tx.account.findUnique({
    where: { tenantId_code: { tenantId, code } },
  });
  if (!account) {
    throw new AppError(
      `الحساب المحاسبي الأساسي برمز (${code}) غير موجود في دليل الحسابات`,
      400,
      "ACCOUNT_NOT_FOUND",
    );
  }
  return account;
}

export async function createAndPostJournalEntry(
  tx: Tx,
  input: {
    tenantId: string;
    branchId?: string | null;
    userId: string;
    entryDate: Date;
    description: string;
    lines: JournalLineInput[];
    reversalOfId?: string | null;
    reversalReason?: string | null;
  },
) {
  const nonZeroLines = input.lines
    .map((l) => ({
      ...l,
      debit: roundMoney(l.debit),
      credit: roundMoney(l.credit),
    }))
    .filter((l) => !l.debit.isZero() || !l.credit.isZero());

  if (nonZeroLines.length < 2) {
    throw new AppError("القيد المحاسبي يجب أن يحتوي على طرفين على الأقل", 400, "INVALID_JOURNAL");
  }

  let totalDebit = toDecimal(0);
  let totalCredit = toDecimal(0);

  for (const line of nonZeroLines) {
    if (line.debit.isNegative() || line.credit.isNegative()) {
      throw new AppError("لا يمكن أن تكون قيم المدين أو الدائن سالبة", 400, "INVALID_JOURNAL");
    }
    if (!line.debit.isZero() && !line.credit.isZero()) {
      throw new AppError("السطر الواحد لا يمكن أن يكون مديناً ودائناً في نفس الوقت", 400, "INVALID_JOURNAL");
    }
    totalDebit = addDecimal(totalDebit, line.debit);
    totalCredit = addDecimal(totalCredit, line.credit);
  }

  if (!totalDebit.equals(totalCredit)) {
    throw new AppError(
      `القيد غير متوازن: إجمالي المدين (${totalDebit.toFixed(4)}) لا يساوي إجمالي الدائن (${totalCredit.toFixed(4)})`,
      400,
      "UNBALANCED_JOURNAL",
    );
  }

  const period = await findOpenFiscalPeriod(tx, input.tenantId, input.entryDate);

  // Verify accounts exist and allow posting
  const accountIds = Array.from(new Set(nonZeroLines.map((l) => l.accountId)));
  const accounts = await tx.account.findMany({
    where: { tenantId: input.tenantId, id: { in: accountIds } },
    select: { id: true, name: true, isPostingAllowed: true, isActive: true },
  });
  if (accounts.length !== accountIds.length) {
    throw new AppError("أحد الحسابات المحاسبية غير موجود", 400, "ACCOUNT_NOT_FOUND");
  }
  for (const acc of accounts) {
    if (!acc.isPostingAllowed) {
      throw new AppError(`الحساب "${acc.name}" حساب تجميعي لا يقبل الترحيل المباشر`, 400, "NON_POSTING_ACCOUNT");
    }
    if (!acc.isActive) {
      throw new AppError(`الحساب "${acc.name}" غير نشط`, 400, "INACTIVE_ACCOUNT");
    }
  }

  const entryNumber = await nextJournalNumber(tx, input.tenantId);

  const entry = await tx.journalEntry.create({
    data: {
      tenantId: input.tenantId,
      branchId: input.branchId ?? null,
      fiscalPeriodId: period?.id ?? null,
      createdById: input.userId,
      postedById: input.userId,
      entryNumber,
      entryDate: input.entryDate,
      description: input.description,
      status: JournalEntryStatus.POSTED,
      postedAt: new Date(),
      reversalOfId: input.reversalOfId ?? null,
      reversalReason: input.reversalReason ?? null,
      lines: {
        create: nonZeroLines.map((l, idx) => ({
          tenantId: input.tenantId,
          accountId: l.accountId,
          partyId: l.partyId ?? null,
          description: l.description ?? null,
          debit: l.debit,
          credit: l.credit,
          lineNumber: idx + 1,
        })),
      },
    },
    include: { lines: { include: { account: true, party: true } } },
  });

  return entry;
}

export async function reverseJournalEntryInTx(
  tx: Tx,
  tenantId: string,
  userId: string,
  entryId: string,
  reason: string,
) {
  const original = await tx.journalEntry.findUnique({
    where: { tenantId_id: { tenantId, id: entryId } },
    include: { lines: true, reversedBy: true },
  });
  if (!original) {
    throw new AppError("القيد المحاسبي غير موجود", 404, "NOT_FOUND");
  }
  if (original.status === JournalEntryStatus.REVERSED || original.reversedBy) {
    return original.reversedBy;
  }
  if (original.status !== JournalEntryStatus.POSTED) {
    throw new AppError("لا يمكن عكس قيد غير مرحّل", 400, "INVALID_STATUS");
  }

  const reversing = await createAndPostJournalEntry(tx, {
    tenantId,
    branchId: original.branchId,
    userId,
    entryDate: new Date(),
    description: `قيد عكسي للقيد ${original.entryNumber}: ${reason}`,
    reversalOfId: original.id,
    reversalReason: reason,
    lines: original.lines.map((l) => ({
      accountId: l.accountId,
      partyId: l.partyId,
      description: `عكس: ${l.description ?? original.description}`,
      debit: l.credit.toString(),
      credit: l.debit.toString(),
    })),
  });

  await tx.journalEntry.update({
    where: { tenantId_id: { tenantId, id: original.id } },
    data: {
      status: JournalEntryStatus.REVERSED,
      reversedAt: new Date(),
      reversalReason: reason,
    },
  });

  await logAudit(
    {
      tenantId,
      userId,
      action: "REVERSE_JOURNAL_ENTRY",
      entityType: "JournalEntry",
      entityId: original.id,
      reason,
      oldValue: { status: original.status, entryNumber: original.entryNumber },
      newValue: { status: JournalEntryStatus.REVERSED, reversalEntryNumber: reversing.entryNumber },
    },
    tx,
  );

  return reversing;
}

export async function reverseJournalEntry(
  tenantId: string,
  userId: string,
  entryId: string,
  reason: string,
) {
  return prisma.$transaction((tx) =>
    reverseJournalEntryInTx(tx, tenantId, userId, entryId, reason),
  );
}

export async function listAccounts(tenantId: string) {
  return prisma.account.findMany({
    where: { tenantId },
    orderBy: { code: "asc" },
    include: { parent: { select: { id: true, code: true, name: true } } },
  });
}

export async function createAccount(
  tenantId: string,
  userId: string,
  input: {
    code: string;
    name: string;
    type: AccountType;
    normalBalance: NormalBalance;
    parentId?: string | null;
    isPostingAllowed?: boolean;
  },
) {
  return prisma.$transaction(async (tx) => {
    const account = await tx.account.create({
      data: {
        tenantId,
        code: input.code.trim(),
        name: input.name.trim(),
        type: input.type,
        normalBalance: input.normalBalance,
        parentId: input.parentId || null,
        isPostingAllowed: input.isPostingAllowed ?? true,
        isSystem: false,
      },
    });
    await logAudit(
      {
        tenantId,
        userId,
        action: "CREATE_ACCOUNT",
        entityType: "Account",
        entityId: account.id,
        newValue: { code: account.code, name: account.name, type: account.type },
      },
      tx,
    );
    return account;
  });
}

export async function updateAccount(
  tenantId: string,
  userId: string,
  id: string,
  input: { name?: string; isActive?: boolean; isPostingAllowed?: boolean },
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.account.findUnique({
      where: { tenantId_id: { tenantId, id } },
    });
    if (!existing) throw new AppError("الحساب غير موجود", 404, "NOT_FOUND");
    const updated = await tx.account.update({
      where: { tenantId_id: { tenantId, id } },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.isPostingAllowed !== undefined ? { isPostingAllowed: input.isPostingAllowed } : {}),
      },
    });
    await logAudit(
      {
        tenantId,
        userId,
        action: "UPDATE_ACCOUNT",
        entityType: "Account",
        entityId: id,
        oldValue: { name: existing.name, isActive: existing.isActive },
        newValue: { name: updated.name, isActive: updated.isActive },
      },
      tx,
    );
    return updated;
  });
}

export async function deleteAccount(
  tenantId: string,
  userId: string,
  id: string,
  reason: string,
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.account.findUnique({
      where: { tenantId_id: { tenantId, id } },
      include: { _count: { select: { journalLines: true, children: true, paymentChannels: true } } },
    });
    if (!existing) throw new AppError("الحساب غير موجود", 404, "NOT_FOUND");
    if (existing.isSystem) throw new AppError("لا يمكن حذف حساب نظام أساسي", 400, "SYSTEM_ACCOUNT");
    if (existing._count.journalLines > 0 || existing._count.children > 0 || existing._count.paymentChannels > 0) {
      throw new AppError("لا يمكن حذف حساب مرتبط بحركات أو حسابات فرعية أو قنوات دفع", 400, "ACCOUNT_IN_USE");
    }
    await tx.account.delete({ where: { tenantId_id: { tenantId, id } } });
    await logAudit(
      {
        tenantId,
        userId,
        action: "DELETE_ACCOUNT",
        entityType: "Account",
        entityId: id,
        reason,
        oldValue: { code: existing.code, name: existing.name },
      },
      tx,
    );
    return { deleted: true };
  });
}

export async function listJournalEntries(
  tenantId: string,
  filters?: { fromDate?: string; toDate?: string; status?: JournalEntryStatus },
) {
  return prisma.journalEntry.findMany({
    where: {
      tenantId,
      ...(filters?.status ? { status: filters.status } : {}),
      ...(filters?.fromDate || filters?.toDate
        ? {
            entryDate: {
              ...(filters.fromDate ? { gte: new Date(filters.fromDate) } : {}),
              ...(filters.toDate ? { lte: new Date(filters.toDate) } : {}),
            },
          }
        : {}),
    },
    orderBy: [{ entryDate: "desc" }, { createdAt: "desc" }],
    take: 200,
    include: {
      createdBy: { select: { id: true, name: true } },
      lines: {
        orderBy: { lineNumber: "asc" },
        include: {
          account: { select: { id: true, code: true, name: true } },
          party: { select: { id: true, name: true } },
        },
      },
      reversedBy: { select: { id: true, entryNumber: true } },
      reversalOf: { select: { id: true, entryNumber: true } },
    },
  });
}

export async function createManualJournalEntry(
  tenantId: string,
  userId: string,
  input: {
    branchId?: string | null;
    entryDate: string;
    description: string;
    lines: JournalLineInput[];
  },
) {
  return prisma.$transaction(async (tx) => {
    const entry = await createAndPostJournalEntry(tx, {
      tenantId,
      branchId: input.branchId,
      userId,
      entryDate: new Date(input.entryDate),
      description: input.description.trim(),
      lines: input.lines,
    });
    await logAudit(
      {
        tenantId,
        userId,
        action: "CREATE_MANUAL_JOURNAL",
        entityType: "JournalEntry",
        entityId: entry.id,
        newValue: { entryNumber: entry.entryNumber, description: entry.description },
      },
      tx,
    );
    return entry;
  });
}

export async function listFiscalPeriods(tenantId: string) {
  return prisma.fiscalPeriod.findMany({
    where: { tenantId },
    orderBy: { startDate: "desc" },
  });
}

export async function createFiscalPeriod(
  tenantId: string,
  userId: string,
  input: { name: string; startDate: string; endDate: string },
) {
  const start = new Date(input.startDate);
  const end = new Date(input.endDate);
  if (end < start) {
    throw new AppError("تاريخ النهاية يجب أن يكون بعد تاريخ البداية", 400, "INVALID_DATES");
  }
  return prisma.$transaction(async (tx) => {
    const period = await tx.fiscalPeriod.create({
      data: {
        tenantId,
        name: input.name.trim(),
        startDate: start,
        endDate: end,
        status: FiscalPeriodStatus.OPEN,
      },
    });
    await logAudit(
      {
        tenantId,
        userId,
        action: "CREATE_FISCAL_PERIOD",
        entityType: "FiscalPeriod",
        entityId: period.id,
        newValue: { name: period.name },
      },
      tx,
    );
    return period;
  });
}

export async function updateFiscalPeriodStatus(
  tenantId: string,
  userId: string,
  id: string,
  status: FiscalPeriodStatus,
  reason?: string,
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.fiscalPeriod.findUnique({
      where: { tenantId_id: { tenantId, id } },
    });
    if (!existing) throw new AppError("الفترة المالية غير موجودة", 404, "NOT_FOUND");
    const updated = await tx.fiscalPeriod.update({
      where: { tenantId_id: { tenantId, id } },
      data: {
        status,
        closedAt: status === FiscalPeriodStatus.CLOSED ? new Date() : null,
      },
    });
    await logAudit(
      {
        tenantId,
        userId,
        action: "UPDATE_FISCAL_PERIOD_STATUS",
        entityType: "FiscalPeriod",
        entityId: id,
        reason,
        oldValue: { status: existing.status },
        newValue: { status: updated.status },
      },
      tx,
    );
    return updated;
  });
}
