import { z } from "zod";
import {
  assertDeleteProtection,
  handleApiError,
  jsonOk,
  parseJsonBody,
  requireApiPermission,
} from "@/src/lib/api-helpers";
import { requireAuth } from "@/src/lib/auth";
import { createUnit, deleteUnit, listUnits, updateUnit } from "@/src/services/settings.service";

const createSchema = z.object({
  code: z.string().min(1, "الرمز مطلوب").max(30),
  name: z.string().min(1, "الاسم مطلوب").max(80),
  symbol: z.string().min(1, "الرمز المختصر مطلوب").max(20),
});

const updateSchema = z.object({
  id: z.string().min(1),
  code: z.string().min(1).max(30).optional(),
  name: z.string().min(1).max(80).optional(),
  symbol: z.string().min(1).max(20).optional(),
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
    return jsonOk(await listUnits(user.tenantId));
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiPermission("settings:manage");
    const body = await parseJsonBody(request, createSchema);
    return jsonOk(await createUnit(user.tenantId, user.id, body), 201);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireApiPermission("settings:manage");
    const body = await parseJsonBody(request, updateSchema);
    return jsonOk(await updateUnit(user.tenantId, user.id, body.id, body));
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireApiPermission("settings:manage");
    const body = await parseJsonBody(request, deleteSchema);
    const reason = await assertDeleteProtection(user.tenantId, body.deletePassword, body.reason);
    return jsonOk(await deleteUnit(user.tenantId, user.id, body.id, reason));
  } catch (error) {
    return handleApiError(error);
  }
}
