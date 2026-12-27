import { z } from "zod";
import { InvoiceType, PaymentTerms, UserRole } from "@/app/generated/prisma/client";
import {
  assertDeleteProtection,
  handleApiError,
  jsonOk,
  parseJsonBody,
  requireApiRole,
} from "@/src/lib/api-helpers";
import { requireAuth } from "@/src/lib/auth";
import { hasPermission } from "@/src/lib/permissions";
import { cancelInvoice, getInvoiceById, updateInvoice } from "@/src/services/invoices.service";

const lineSchema = z.object({
  itemId: z.string().min(1),
  unitId: z.string().min(1),
  quantity: z.union([z.string(), z.number()]),
  unitPrice: z.union([z.string(), z.number()]),
  discountRate: z.union([z.string(), z.number()]).optional(),
  taxRateId: z.string().nullable().optional(),
  taxRate: z.union([z.string(), z.number()]).optional(),
});

const updateSchema = z.object({
  branchId: z.string().min(1),
  warehouseId: z.string().min(1),
  partyId: z.string().min(1),
  type: z.nativeEnum(InvoiceType),
  paymentTerms: z.nativeEnum(PaymentTerms),
  paymentChannelId: z.string().nullable().optional(),
  paidAmount: z.union([z.string(), z.number()]).optional(),
  invoiceDate: z.string().min(8),
  dueDate: z.string().nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
  lines: z.array(lineSchema).min(1),
  reason: z.string().min(3, "سبب التعديل مطلوب لإثباته في سجل التدقيق"),
});

const deleteSchema = z.object({
  deletePassword: z.string(),
  reason: z.string(),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireAuth();
    const { id } = await context.params;
    const includeCosts = hasPermission(user.role, "costs:read");
    return jsonOk(await getInvoiceById(user.tenantId, id, { includeCosts }));
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireApiRole(UserRole.ADMIN, UserRole.ACCOUNTANT);
    const { id } = await context.params;
    const body = await parseJsonBody(request, updateSchema);
    return jsonOk(await updateInvoice(user.tenantId, user.id, id, body));
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireApiRole(UserRole.ADMIN, UserRole.ACCOUNTANT);
    const { id } = await context.params;
    const body = await parseJsonBody(request, deleteSchema);
    const reason = await assertDeleteProtection(user.tenantId, body.deletePassword, body.reason);
    return jsonOk(await cancelInvoice(user.tenantId, user.id, id, reason));
  } catch (error) {
    return handleApiError(error);
  }
}
