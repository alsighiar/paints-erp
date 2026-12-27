import { z } from "zod";
import { ItemType } from "@/app/generated/prisma/client";
import {
  assertDeleteProtection,
  handleApiError,
  jsonOk,
  parseJsonBody,
  requireApiPermission,
} from "@/src/lib/api-helpers";
import { requireAuth } from "@/src/lib/auth";
import { hasPermission } from "@/src/lib/permissions";
import { createItem, deleteItem, listItems, updateItem } from "@/src/services/inventory.service";

const altUnitSchema = z.object({
  unitId: z.string().min(1),
  conversionFactor: z.union([z.string(), z.number()]),
  barcode: z.string().max(80).nullable().optional(),
});

const createSchema = z.object({
  code: z.string().min(1).max(40),
  barcode: z.string().max(80).nullable().optional(),
  name: z.string().min(1).max(160),
  description: z.string().max(500).nullable().optional(),
  categoryId: z.string().nullable().optional(),
  baseUnitId: z.string().min(1),
  type: z.nativeEnum(ItemType),
  retailPrice: z.union([z.string(), z.number()]).optional(),
  wholesalePrice: z.union([z.string(), z.number()]).optional(),
  contractorPrice: z.union([z.string(), z.number()]).optional(),
  altUnits: z.array(altUnitSchema).optional(),
  openingStock: z
    .object({
      warehouseId: z.string().min(1),
      quantity: z.union([z.string(), z.number()]),
      unitCost: z.union([z.string(), z.number()]),
    })
    .optional(),
});

const updateSchema = z.object({
  id: z.string().min(1),
  barcode: z.string().max(80).nullable().optional(),
  name: z.string().min(1).max(160).optional(),
  description: z.string().max(500).nullable().optional(),
  categoryId: z.string().nullable().optional(),
  type: z.nativeEnum(ItemType).optional(),
  isActive: z.boolean().optional(),
  retailPrice: z.union([z.string(), z.number()]).optional(),
  altUnits: z.array(altUnitSchema).optional(),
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
    const search = searchParams.get("search") ?? undefined;
    const typeParam = searchParams.get("type");
    const type = typeParam && typeParam in ItemType ? (typeParam as ItemType) : undefined;
    const includeCosts = hasPermission(user.role, "costs:read");
    return jsonOk(await listItems(user.tenantId, { search, type, includeCosts }));
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiPermission("inventory:manage");
    const body = await parseJsonBody(request, createSchema);
    return jsonOk(await createItem(user.tenantId, user.id, body), 201);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireApiPermission("inventory:manage");
    const body = await parseJsonBody(request, updateSchema);
    return jsonOk(await updateItem(user.tenantId, user.id, body.id, body));
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireApiPermission("inventory:manage");
    const body = await parseJsonBody(request, deleteSchema);
    const reason = await assertDeleteProtection(user.tenantId, body.deletePassword, body.reason);
    return jsonOk(await deleteItem(user.tenantId, user.id, body.id, reason));
  } catch (error) {
    return handleApiError(error);
  }
}
