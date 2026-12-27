import { z } from "zod";
import { PartyType, PriceTier, UserRole } from "@/app/generated/prisma/client";
import {
  assertDeleteProtection,
  handleApiError,
  jsonOk,
  parseJsonBody,
  requireApiRole,
} from "@/src/lib/api-helpers";
import { requireAuth } from "@/src/lib/auth";
import { createParty, deleteParty, listParties, updateParty } from "@/src/services/parties.service";

const createSchema = z.object({
  code: z.string().min(1).max(30),
  name: z.string().min(2).max(160),
  type: z.nativeEnum(PartyType),
  phone: z.string().max(40).nullable().optional(),
  email: z.string().email().nullable().optional().or(z.literal("")),
  address: z.string().max(250).nullable().optional(),
  taxNumber: z.string().max(60).nullable().optional(),
  creditLimit: z.union([z.string(), z.number()]).optional(),
  openingBalance: z.union([z.string(), z.number()]).optional(),
  defaultPriceTier: z.nativeEnum(PriceTier).optional(),
});

const updateSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(2).max(160).optional(),
  type: z.nativeEnum(PartyType).optional(),
  phone: z.string().max(40).nullable().optional(),
  email: z.string().email().nullable().optional().or(z.literal("")),
  address: z.string().max(250).nullable().optional(),
  taxNumber: z.string().max(60).nullable().optional(),
  creditLimit: z.union([z.string(), z.number()]).optional(),
  openingBalance: z.union([z.string(), z.number()]).optional(),
  defaultPriceTier: z.nativeEnum(PriceTier).optional(),
  isActive: z.boolean().optional(),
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
    const type = typeParam && typeParam in PartyType ? (typeParam as PartyType) : undefined;
    const search = searchParams.get("search") ?? undefined;
    return jsonOk(await listParties(user.tenantId, { type, search }));
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiRole(UserRole.ADMIN, UserRole.ACCOUNTANT, UserRole.CASHIER);
    const body = await parseJsonBody(request, createSchema);
    return jsonOk(
      await createParty(user.tenantId, user.id, { ...body, email: body.email || null }),
      201,
    );
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireApiRole(UserRole.ADMIN, UserRole.ACCOUNTANT);
    const body = await parseJsonBody(request, updateSchema);
    return jsonOk(
      await updateParty(user.tenantId, user.id, body.id, { ...body, email: body.email === "" ? null : body.email }),
    );
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireApiRole(UserRole.ADMIN, UserRole.ACCOUNTANT);
    const body = await parseJsonBody(request, deleteSchema);
    const reason = await assertDeleteProtection(user.tenantId, body.deletePassword, body.reason);
    return jsonOk(await deleteParty(user.tenantId, user.id, body.id, reason));
  } catch (error) {
    return handleApiError(error);
  }
}
