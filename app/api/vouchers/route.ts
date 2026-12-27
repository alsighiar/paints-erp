import { z } from "zod";
import { UserRole, VoucherStatus, VoucherType } from "@/app/generated/prisma/client";
import {
  assertDeleteProtection,
  handleApiError,
  jsonOk,
  parseJsonBody,
  requireApiPermission,
  requireApiRole,
} from "@/src/lib/api-helpers";
import { requireAuth } from "@/src/lib/auth";
import { assertPermission } from "@/src/lib/permissions";
import { cancelVoucher, createVoucher, listVouchers } from "@/src/services/vouchers.service";

const createSchema = z.object({
  branchId: z.string().min(1),
  partyId: z.string().min(1),
  paymentChannelId: z.string().min(1),
  type: z.nativeEnum(VoucherType),
  voucherDate: z.string().min(8),
  amount: z.union([z.string(), z.number()]),
  referenceNumber: z.string().max(80).nullable().optional(),
  checkNumber: z.string().max(80).nullable().optional(),
  checkDueDate: z.string().nullable().optional(),
  notes: z.string().max(400).nullable().optional(),
  allocations: z
    .array(z.object({ invoiceId: z.string().min(1), amount: z.union([z.string(), z.number()]) }))
    .optional(),
});

const deleteSchema = z.object({
  id: z.string().min(1),
  deletePassword: z.string(),
  reason: z.string(),
});

export async function GET(request: Request) {
  try {
    const user = await requireAuth();
    const { searchParams } = new URL(request.url);
    const typeParam = searchParams.get("type");
    const statusParam = searchParams.get("status");
    const type = typeParam && typeParam in VoucherType ? (typeParam as VoucherType) : undefined;
    const status = statusParam && statusParam in VoucherStatus ? (statusParam as VoucherStatus) : undefined;
    // CASHIER can only read RECEIPT vouchers
    const effectiveType = user.role === UserRole.CASHIER ? VoucherType.RECEIPT : type;
    if (user.role !== UserRole.CASHIER && user.role !== UserRole.ADMIN && user.role !== UserRole.ACCOUNTANT && user.role !== UserRole.AUDITOR) {
      assertPermission(user.role, "vouchers:receipts:read");
    }
    return jsonOk(
      await listVouchers(user.tenantId, {
        type: effectiveType,
        status,
        fromDate: searchParams.get("fromDate") || undefined,
        toDate: searchParams.get("toDate") || undefined,
        partyId: searchParams.get("partyId") || undefined,
        paymentChannelId: searchParams.get("paymentChannelId") || undefined,
      }),
    );
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const body = await parseJsonBody(request, createSchema);
    const perm =
      body.type === VoucherType.RECEIPT ? "vouchers:receipts:create" : "vouchers:payments:create";
    const user = await requireApiPermission(perm);
    return jsonOk(await createVoucher(user.tenantId, user.id, body), 201);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireApiRole(UserRole.ADMIN, UserRole.ACCOUNTANT);
    const body = await parseJsonBody(request, deleteSchema);
    const reason = await assertDeleteProtection(user.tenantId, body.deletePassword, body.reason);
    return jsonOk(await cancelVoucher(user.tenantId, user.id, body.id, reason));
  } catch (error) {
    return handleApiError(error);
  }
}
