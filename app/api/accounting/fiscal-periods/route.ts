import { z } from "zod";
import { FiscalPeriodStatus } from "@/app/generated/prisma/client";
import { handleApiError, jsonOk, parseJsonBody, requireApiPermission } from "@/src/lib/api-helpers";
import {
  createFiscalPeriod,
  listFiscalPeriods,
  updateFiscalPeriodStatus,
} from "@/src/services/accounting.service";

const createSchema = z.object({
  name: z.string().min(2).max(100),
  startDate: z.string().min(8),
  endDate: z.string().min(8),
});

const patchSchema = z.object({
  id: z.string().min(1),
  status: z.nativeEnum(FiscalPeriodStatus),
  reason: z.string().optional(),
});

export async function GET() {
  try {
    const user = await requireApiPermission("reports:financial:read");
    return jsonOk(await listFiscalPeriods(user.tenantId));
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiPermission("fiscal-periods:manage");
    const body = await parseJsonBody(request, createSchema);
    return jsonOk(await createFiscalPeriod(user.tenantId, user.id, body), 201);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireApiPermission("fiscal-periods:manage");
    const body = await parseJsonBody(request, patchSchema);
    return jsonOk(
      await updateFiscalPeriodStatus(user.tenantId, user.id, body.id, body.status, body.reason),
    );
  } catch (error) {
    return handleApiError(error);
  }
}
