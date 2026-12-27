import { z } from "zod";
import { handleApiError, jsonOk, parseJsonBody, requireApiPermission } from "@/src/lib/api-helpers";
import { requireAuth } from "@/src/lib/auth";
import { createTaxRate, listTaxRates } from "@/src/services/settings.service";

const createSchema = z.object({
  code: z.string().min(1).max(30),
  name: z.string().min(1).max(100),
  rate: z.union([z.string(), z.number()]),
});

export async function GET() {
  try {
    const user = await requireAuth();
    return jsonOk(await listTaxRates(user.tenantId));
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiPermission("settings:manage");
    const body = await parseJsonBody(request, createSchema);
    return jsonOk(await createTaxRate(user.tenantId, user.id, body), 201);
  } catch (error) {
    return handleApiError(error);
  }
}
