import { z } from "zod";
import { WarehouseType } from "@/app/generated/prisma/client";
import {
  assertDeleteProtection,
  handleApiError,
  jsonOk,
  parseJsonBody,
  requireApiPermission,
} from "@/src/lib/api-helpers";
import { requireAuth } from "@/src/lib/auth";
import {
  createWarehouse,
  deleteWarehouse,
  listWarehouses,
  updateWarehouse,
} from "@/src/services/inventory.service";

const createSchema = z.object({
  branchId: z.string().min(1),
  code: z.string().min(1).max(30),
  name: z.string().min(1).max(120),
  type: z.nativeEnum(WarehouseType),
  address: z.string().max(250).nullable().optional(),
});

const updateSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(120).optional(),
  type: z.nativeEnum(WarehouseType).optional(),
  address: z.string().max(250).nullable().optional(),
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
    return jsonOk(await listWarehouses(user.tenantId));
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiPermission("inventory:manage");
    const body = await parseJsonBody(request, createSchema);
    return jsonOk(await createWarehouse(user.tenantId, user.id, body), 201);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireApiPermission("inventory:manage");
    const body = await parseJsonBody(request, updateSchema);
    return jsonOk(await updateWarehouse(user.tenantId, user.id, body.id, body));
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireApiPermission("inventory:manage");
    const body = await parseJsonBody(request, deleteSchema);
    const reason = await assertDeleteProtection(user.tenantId, body.deletePassword, body.reason);
    return jsonOk(await deleteWarehouse(user.tenantId, user.id, body.id, reason));
  } catch (error) {
    return handleApiError(error);
  }
}
