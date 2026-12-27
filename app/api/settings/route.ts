import { z } from "zod";
import { UserRole } from "@/app/generated/prisma/client";
import { handleApiError, jsonOk, parseJsonBody, requireApiPermission } from "@/src/lib/api-helpers";
import { requireAuth } from "@/src/lib/auth";
import { getTenantSettings, updateTenantSettings } from "@/src/services/settings.service";

const updateSchema = z.object({
  companyName: z.string().min(2).max(150).optional(),
  companyPhone: z.string().max(50).nullable().optional(),
  companyAddress: z.string().max(250).nullable().optional(),
  taxNumber: z.string().max(60).nullable().optional(),
  currencyCode: z.string().min(3).max(5).optional(),
  idleTimeoutMinutes: z.number().int().min(5).max(480).optional(),
});

export async function GET() {
  try {
    const user = await requireAuth();
    // CASHIER cannot view full settings
    if (user.role === UserRole.CASHIER) {
      return jsonOk({ idleTimeoutMinutes: 30, restricted: true });
    }
    const settings = await getTenantSettings(user.tenantId);
    return jsonOk(settings);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireApiPermission("settings:manage");
    const body = await parseJsonBody(request, updateSchema);
    const updated = await updateTenantSettings(user.tenantId, user.id, body);
    return jsonOk(updated);
  } catch (error) {
    return handleApiError(error);
  }
}
