import { z } from "zod";
import { InvoiceStatus, InvoiceType, PaymentTerms, UserRole } from "@/app/generated/prisma/client";
import { handleApiError, jsonOk, parseJsonBody, requireApiPermission } from "@/src/lib/api-helpers";
import { requireAuth } from "@/src/lib/auth";
import { assertPermission, hasPermission } from "@/src/lib/permissions";
import { createInvoice, listInvoices } from "@/src/services/invoices.service";

const lineSchema = z.object({
  itemId: z.string().min(1),
  unitId: z.string().min(1),
  quantity: z.union([z.string(), z.number()]),
  unitPrice: z.union([z.string(), z.number()]),
  discountRate: z.union([z.string(), z.number()]).optional(),
  taxRateId: z.string().nullable().optional(),
  taxRate: z.union([z.string(), z.number()]).optional(),
});

const createSchema = z.object({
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
  originalInvoiceId: z.string().nullable().optional(),
  lines: z.array(lineSchema).min(1),
});

export async function GET(request: Request) {
  try {
    const user = await requireAuth();
    const { searchParams } = new URL(request.url);
    const typeParam = searchParams.get("type");
    const statusParam = searchParams.get("status");
    const type = typeParam && typeParam in InvoiceType ? (typeParam as InvoiceType) : undefined;
    const status = statusParam && statusParam in InvoiceStatus ? (statusParam as InvoiceStatus) : undefined;

    if (user.role === UserRole.CASHIER) {
      const effectiveType =
        type === InvoiceType.SALES || type === InvoiceType.SALES_RETURN ? type : InvoiceType.SALES;
      return jsonOk(
        await listInvoices(
          user.tenantId,
          {
            fromDate: searchParams.get("fromDate") || undefined,
            toDate: searchParams.get("toDate") || undefined,
            invoiceNumber: searchParams.get("invoiceNumber") || undefined,
            partyId: searchParams.get("partyId") || undefined,
            warehouseId: searchParams.get("warehouseId") || undefined,
            type: effectiveType,
            status,
          },
          { includeCosts: false },
        ),
      );
    }

    if (user.role !== UserRole.ADMIN && user.role !== UserRole.ACCOUNTANT && user.role !== UserRole.AUDITOR) {
      assertPermission(user.role, "invoices:sales:read");
    }

    const includeCosts = hasPermission(user.role, "costs:read");
    return jsonOk(
      await listInvoices(
        user.tenantId,
        {
          fromDate: searchParams.get("fromDate") || undefined,
          toDate: searchParams.get("toDate") || undefined,
          invoiceNumber: searchParams.get("invoiceNumber") || undefined,
          partyId: searchParams.get("partyId") || undefined,
          warehouseId: searchParams.get("warehouseId") || undefined,
          type,
          status,
        },
        { includeCosts },
      ),
    );
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const body = await parseJsonBody(request, createSchema);
    const perm =
      body.type === InvoiceType.SALES
        ? "invoices:sales:create"
        : body.type === InvoiceType.PURCHASE
          ? "invoices:purchases:create"
          : "invoices:returns:create";
    const user = await requireApiPermission(perm);
    return jsonOk(await createInvoice(user.tenantId, user.id, body), 201);
  } catch (error) {
    return handleApiError(error);
  }
}
