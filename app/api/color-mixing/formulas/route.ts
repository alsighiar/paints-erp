import { z } from "zod";
import {
  assertDeleteProtection,
  handleApiError,
  jsonOk,
  parseJsonBody,
  requireApiPermission,
} from "@/src/lib/api-helpers";
import { requireAuth } from "@/src/lib/auth";
import { createFormula, deleteFormula, listFormulas } from "@/src/services/color-mixing.service";

const createSchema = z.object({
  code: z.string().min(1).max(40),
  name: z.string().min(2).max(160),
  baseItemId: z.string().min(1),
  outputItemId: z.string().min(1),
  baseQuantity: z.union([z.string(), z.number()]),
  outputQuantity: z.union([z.string(), z.number()]),
  lines: z
    .array(
      z.object({
        colorantItemId: z.string().min(1),
        quantityMl: z.union([z.string(), z.number()]),
      }),
    )
    .min(1),
});

const deleteSchema = z.object({
  id: z.string().min(1),
  deletePassword: z.string(),
  reason: z.string(),
});

export async function GET() {
  try {
    const user = await requireAuth();
    return jsonOk(await listFormulas(user.tenantId));
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiPermission("mixing:manage");
    const body = await parseJsonBody(request, createSchema);
    return jsonOk(await createFormula(user.tenantId, user.id, body), 201);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireApiPermission("mixing:manage");
    const body = await parseJsonBody(request, deleteSchema);
    const reason = await assertDeleteProtection(user.tenantId, body.deletePassword, body.reason);
    return jsonOk(await deleteFormula(user.tenantId, user.id, body.id, reason));
  } catch (error) {
    return handleApiError(error);
  }
}
