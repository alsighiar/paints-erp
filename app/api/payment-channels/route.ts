import { z } from "zod";
import { PaymentChannelType } from "@/app/generated/prisma/client";
import {
  assertDeleteProtection,
  handleApiError,
  jsonOk,
  parseJsonBody,
  requireApiPermission,
} from "@/src/lib/api-helpers";
import { requireAuth } from "@/src/lib/auth";
import {
  createPaymentChannel,
  deletePaymentChannel,
  listPaymentChannels,
  updatePaymentChannel,
} from "@/src/services/vouchers.service";

const createSchema = z.object({
  code: z.string().min(1).max(30),
  name: z.string().min(1).max(120),
  type: z.nativeEnum(PaymentChannelType),
  accountId: z.string().min(1),
});

const updateSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(120).optional(),
  type: z.nativeEnum(PaymentChannelType).optional(),
  isActive: z.boolean().optional(),
});

const deleteSchema = z.object({
  id: z.string().min(1),
  deletePassword: z.string(),
  reason: z.string(),
});

export async function GET() {
  try {
    const user = await requireAuth();
    return jsonOk(await listPaymentChannels(user.tenantId));
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiPermission("accounts:manage");
    const body = await parseJsonBody(request, createSchema);
    return jsonOk(await createPaymentChannel(user.tenantId, user.id, body), 201);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireApiPermission("accounts:manage");
    const body = await parseJsonBody(request, updateSchema);
    return jsonOk(await updatePaymentChannel(user.tenantId, user.id, body.id, body));
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireApiPermission("accounts:manage");
    const body = await parseJsonBody(request, deleteSchema);
    const reason = await assertDeleteProtection(user.tenantId, body.deletePassword, body.reason);
    return jsonOk(await deletePaymentChannel(user.tenantId, user.id, body.id, reason));
  } catch (error) {
    return handleApiError(error);
  }
}
