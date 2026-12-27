import { Prisma } from "@/app/generated/prisma/client";

type Tx = Prisma.TransactionClient;

export function formatDocNumber(prefix: string, seq: number, pad = 5): string {
  const year = new Date().getFullYear();
  return `${prefix}-${year}-${String(seq).padStart(pad, "0")}`;
}

export async function nextJournalNumber(tx: Tx, tenantId: string): Promise<string> {
  const count = await tx.journalEntry.count({ where: { tenantId } });
  let candidate = formatDocNumber("JE", count + 1);
  let i = 1;
  while (
    await tx.journalEntry.findUnique({
      where: { tenantId_entryNumber: { tenantId, entryNumber: candidate } },
      select: { id: true },
    })
  ) {
    i += 1;
    candidate = formatDocNumber("JE", count + i);
  }
  return candidate;
}

export async function nextInvoiceNumber(
  tx: Tx,
  tenantId: string,
  prefix: string,
): Promise<string> {
  const count = await tx.invoice.count({ where: { tenantId } });
  let candidate = formatDocNumber(prefix, count + 1);
  let i = 1;
  while (
    await tx.invoice.findUnique({
      where: { tenantId_invoiceNumber: { tenantId, invoiceNumber: candidate } },
      select: { id: true },
    })
  ) {
    i += 1;
    candidate = formatDocNumber(prefix, count + i);
  }
  return candidate;
}

export async function nextVoucherNumber(
  tx: Tx,
  tenantId: string,
  prefix: string,
): Promise<string> {
  const count = await tx.voucher.count({ where: { tenantId } });
  let candidate = formatDocNumber(prefix, count + 1);
  let i = 1;
  while (
    await tx.voucher.findUnique({
      where: { tenantId_voucherNumber: { tenantId, voucherNumber: candidate } },
      select: { id: true },
    })
  ) {
    i += 1;
    candidate = formatDocNumber(prefix, count + i);
  }
  return candidate;
}

export async function nextMovementNumber(tx: Tx, tenantId: string): Promise<string> {
  const count = await tx.stockMovement.count({ where: { tenantId } });
  let candidate = formatDocNumber("SM", count + 1, 6);
  let i = 1;
  while (
    await tx.stockMovement.findUnique({
      where: { tenantId_movementNumber: { tenantId, movementNumber: candidate } },
      select: { id: true },
    })
  ) {
    i += 1;
    candidate = formatDocNumber("SM", count + i, 6);
  }
  return candidate;
}

export async function nextMixingOrderNumber(tx: Tx, tenantId: string): Promise<string> {
  const count = await tx.colorMixingOrder.count({ where: { tenantId } });
  let candidate = formatDocNumber("MIX", count + 1);
  let i = 1;
  while (
    await tx.colorMixingOrder.findUnique({
      where: { tenantId_orderNumber: { tenantId, orderNumber: candidate } },
      select: { id: true },
    })
  ) {
    i += 1;
    candidate = formatDocNumber("MIX", count + i);
  }
  return candidate;
}
