import {
  PaymentChannelType,
  Prisma,
  VoucherStatus,
  VoucherType,
} from "@/app/generated/prisma/client";
import { AppError } from "@/src/lib/api-helpers";
import { logAudit } from "@/src/lib/audit";
import { prisma } from "@/src/lib/db";
import { addDecimal, roundMoney, toDecimal, type DecimalInput } from "@/src/lib/decimal";
import { nextVoucherNumber } from "@/src/lib/sequences";
import {
  createAndPostJournalEntry,
  getSystemAccount,
  reverseJournalEntryInTx,
} from "./accounting.service";

type Tx = Prisma.TransactionClient;

export async function listPaymentChannels(tenantId: string) {
  return prisma.paymentChannel.findMany({
    where: { tenantId },
    orderBy: { code: "asc" },
    include: { account: { select: { id: true, code: true, name: true } } },
  });
}

export async function createPaymentChannel(
  tenantId: string,
  userId: string,
  input: { code: string; name: string; type: PaymentChannelType; accountId: string },
) {
  return prisma.$transaction(async (tx) => {
    const ch = await tx.paymentChannel.create({
      data: {
        tenantId,
        code: input.code.trim().toUpperCase(),
        name: input.name.trim(),
        type: input.type,
        accountId: input.accountId,
      },
      include: { account: { select: { id: true, code: true, name: true } } },
    });
    await logAudit(
      {
        tenantId,
        userId,
        action: "CREATE_PAYMENT_CHANNEL",
        entityType: "PaymentChannel",
        entityId: ch.id,
        newValue: { code: ch.code, name: ch.name, type: ch.type },
      },
      tx,
    );
    return ch;
  });
}

export async function updatePaymentChannel(
  tenantId: string,
  userId: string,
  id: string,
  input: { name?: string; type?: PaymentChannelType; isActive?: boolean },
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.paymentChannel.findUnique({
      where: { tenantId_id: { tenantId, id } },
    });
    if (!existing) throw new AppError("قناة الدفع غير موجودة", 404, "NOT_FOUND");
    const updated = await tx.paymentChannel.update({
      where: { tenantId_id: { tenantId, id } },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.type !== undefined ? { type: input.type } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });
    await logAudit(
      {
        tenantId,
        userId,
        action: "UPDATE_PAYMENT_CHANNEL",
        entityType: "PaymentChannel",
        entityId: id,
        oldValue: { name: existing.name, isActive: existing.isActive },
        newValue: { name: updated.name, isActive: updated.isActive },
      },
      tx,
    );
    return updated;
  });
}

export async function deletePaymentChannel(
  tenantId: string,
  userId: string,
  id: string,
  reason: string,
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.paymentChannel.findUnique({
      where: { tenantId_id: { tenantId, id } },
      include: { _count: { select: { vouchers: true } } },
    });
    if (!existing) throw new AppError("قناة الدفع غير موجودة", 404, "NOT_FOUND");
    if (existing._count.vouchers > 0) {
      throw new AppError("لا يمكن حذف قناة دفع مرتبطة بسندات قبض أو صرف", 400, "CHANNEL_IN_USE");
    }
    await tx.paymentChannel.delete({ where: { tenantId_id: { tenantId, id } } });
    await logAudit(
      {
        tenantId,
        userId,
        action: "DELETE_PAYMENT_CHANNEL",
        entityType: "PaymentChannel",
        entityId: id,
        reason,
        oldValue: { code: existing.code, name: existing.name },
      },
      tx,
    );
    return { deleted: true };
  });
}

export async function createVoucherInTx(
  tx: Tx,
  input: {
    tenantId: string;
    branchId: string;
    partyId: string;
    paymentChannelId: string;
    userId: string;
    type: VoucherType;
    voucherDate: Date;
    amount: DecimalInput;
    referenceNumber?: string | null;
    checkNumber?: string | null;
    checkDueDate?: Date | null;
    notes?: string | null;
    allocations?: Array<{ invoiceId: string; amount: DecimalInput }>;
  },
) {
  const amount = roundMoney(input.amount);
  if (amount.lte(0)) {
    throw new AppError("مبلغ السند يجب أن يكون أكبر من صفر", 400, "INVALID_AMOUNT");
  }

  const [party, channel] = await Promise.all([
    tx.party.findUnique({ where: { tenantId_id: { tenantId: input.tenantId, id: input.partyId } } }),
    tx.paymentChannel.findUnique({
      where: { tenantId_id: { tenantId: input.tenantId, id: input.paymentChannelId } },
    }),
  ]);
  if (!party) throw new AppError("الطرف (العميل/المورد) غير موجود", 404, "NOT_FOUND");
  if (!channel) throw new AppError("قناة الدفع غير موجودة", 404, "NOT_FOUND");

  const prefix = input.type === VoucherType.RECEIPT ? "RV" : "PV";
  const voucherNumber = await nextVoucherNumber(tx, input.tenantId, prefix);

  // Determine counterparty control account
  const isReceipt = input.type === VoucherType.RECEIPT;
  const partyAccountId = isReceipt
    ? party.receivableAccountId ?? (await getSystemAccount(tx, input.tenantId, "1201")).id
    : party.payableAccountId ?? (await getSystemAccount(tx, input.tenantId, "2101")).id;

  const lines = isReceipt
    ? [
        {
          accountId: channel.accountId,
          description: `سند قبض ${voucherNumber} - ${party.name}`,
          debit: amount.toString(),
          credit: "0",
        },
        {
          accountId: partyAccountId,
          partyId: party.id,
          description: `سند قبض ${voucherNumber} - ${party.name}`,
          debit: "0",
          credit: amount.toString(),
        },
      ]
    : [
        {
          accountId: partyAccountId,
          partyId: party.id,
          description: `سند صرف ${voucherNumber} - ${party.name}`,
          debit: amount.toString(),
          credit: "0",
        },
        {
          accountId: channel.accountId,
          description: `سند صرف ${voucherNumber} - ${party.name}`,
          debit: "0",
          credit: amount.toString(),
        },
      ];

  const journalEntry = await createAndPostJournalEntry(tx, {
    tenantId: input.tenantId,
    branchId: input.branchId,
    userId: input.userId,
    entryDate: input.voucherDate,
    description: `${isReceipt ? "سند قبض" : "سند صرف"} رقم ${voucherNumber} - ${party.name}`,
    lines,
  });

  // Validate allocations total <= amount
  let allocSum = toDecimal(0);
  for (const a of input.allocations ?? []) {
    allocSum = addDecimal(allocSum, a.amount);
  }
  if (allocSum.gt(amount)) {
    throw new AppError("إجمالي التوزيع على الفواتير يتجاوز مبلغ السند", 400, "INVALID_ALLOCATION");
  }

  const voucher = await tx.voucher.create({
    data: {
      tenantId: input.tenantId,
      branchId: input.branchId,
      partyId: party.id,
      paymentChannelId: channel.id,
      createdById: input.userId,
      journalEntryId: journalEntry.id,
      voucherNumber,
      type: input.type,
      status: VoucherStatus.POSTED,
      voucherDate: input.voucherDate,
      amount,
      referenceNumber: input.referenceNumber?.trim() || null,
      checkNumber: input.checkNumber?.trim() || null,
      checkDueDate: input.checkDueDate ?? null,
      notes: input.notes?.trim() || null,
      postedAt: new Date(),
      ...(input.allocations && input.allocations.length > 0
        ? {
            allocations: {
              create: input.allocations.map((a) => ({
                tenantId: input.tenantId,
                invoiceId: a.invoiceId,
                amount: roundMoney(a.amount),
              })),
            },
          }
        : {}),
    },
    include: {
      party: { select: { id: true, name: true, code: true } },
      paymentChannel: { select: { id: true, name: true, type: true } },
      journalEntry: { select: { id: true, entryNumber: true } },
      allocations: true,
    },
  });

  await logAudit(
    {
      tenantId: input.tenantId,
      userId: input.userId,
      action: isReceipt ? "CREATE_RECEIPT_VOUCHER" : "CREATE_PAYMENT_VOUCHER",
      entityType: "Voucher",
      entityId: voucher.id,
      newValue: {
        voucherNumber: voucher.voucherNumber,
        amount: amount.toString(),
        party: party.name,
        channel: channel.name,
      },
    },
    tx,
  );

  return voucher;
}

export async function createVoucher(
  tenantId: string,
  userId: string,
  input: {
    branchId: string;
    partyId: string;
    paymentChannelId: string;
    type: VoucherType;
    voucherDate: string;
    amount: string | number;
    referenceNumber?: string | null;
    checkNumber?: string | null;
    checkDueDate?: string | null;
    notes?: string | null;
    allocations?: Array<{ invoiceId: string; amount: string | number }>;
  },
) {
  return prisma.$transaction((tx) =>
    createVoucherInTx(tx, {
      tenantId,
      branchId: input.branchId,
      partyId: input.partyId,
      paymentChannelId: input.paymentChannelId,
      userId,
      type: input.type,
      voucherDate: new Date(input.voucherDate),
      amount: input.amount,
      referenceNumber: input.referenceNumber,
      checkNumber: input.checkNumber,
      checkDueDate: input.checkDueDate ? new Date(input.checkDueDate) : null,
      notes: input.notes,
      allocations: input.allocations,
    }),
  );
}

export async function listVouchers(
  tenantId: string,
  filters?: {
    type?: VoucherType;
    status?: VoucherStatus;
    fromDate?: string;
    toDate?: string;
    partyId?: string;
    paymentChannelId?: string;
  },
) {
  return prisma.voucher.findMany({
    where: {
      tenantId,
      ...(filters?.type ? { type: filters.type } : {}),
      ...(filters?.status ? { status: filters.status } : {}),
      ...(filters?.partyId ? { partyId: filters.partyId } : {}),
      ...(filters?.paymentChannelId ? { paymentChannelId: filters.paymentChannelId } : {}),
      ...(filters?.fromDate || filters?.toDate
        ? {
            voucherDate: {
              ...(filters.fromDate ? { gte: new Date(filters.fromDate) } : {}),
              ...(filters.toDate ? { lte: new Date(filters.toDate) } : {}),
            },
          }
        : {}),
    },
    orderBy: [{ voucherDate: "desc" }, { createdAt: "desc" }],
    take: 250,
    include: {
      party: { select: { id: true, name: true, code: true } },
      paymentChannel: { select: { id: true, name: true, type: true } },
      branch: { select: { id: true, name: true } },
      createdBy: { select: { id: true, name: true } },
      journalEntry: { select: { id: true, entryNumber: true } },
      allocations: { include: { invoice: { select: { id: true, invoiceNumber: true } } } },
    },
  });
}

export async function cancelVoucherInTx(
  tx: Tx,
  tenantId: string,
  userId: string,
  id: string,
  reason: string,
) {
  const existing = await tx.voucher.findUnique({
    where: { tenantId_id: { tenantId, id } },
  });
  if (!existing) throw new AppError("السند غير موجود", 404, "NOT_FOUND");
  if (existing.status === VoucherStatus.CANCELLED || existing.status === VoucherStatus.REVERSED) {
    throw new AppError("السند ملغى بالفعل", 400, "ALREADY_CANCELLED");
  }

  if (existing.journalEntryId) {
    await reverseJournalEntryInTx(tx, tenantId, userId, existing.journalEntryId, reason);
  }

  const updated = await tx.voucher.update({
    where: { tenantId_id: { tenantId, id } },
    data: {
      status: VoucherStatus.CANCELLED,
      cancellationReason: reason,
    },
  });

  await logAudit(
    {
      tenantId,
      userId,
      action: "CANCEL_VOUCHER",
      entityType: "Voucher",
      entityId: id,
      reason,
      oldValue: { status: existing.status, amount: existing.amount.toString() },
      newValue: { status: VoucherStatus.CANCELLED },
    },
    tx,
  );

  return updated;
}

export async function cancelVoucher(
  tenantId: string,
  userId: string,
  id: string,
  reason: string,
) {
  return prisma.$transaction((tx) => cancelVoucherInTx(tx, tenantId, userId, id, reason));
}
