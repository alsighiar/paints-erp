import { handleApiError, jsonOk, requireApiPermission } from "@/src/lib/api-helpers";
import { listAuditLogs } from "@/src/services/settings.service";

export async function GET() {
  try {
    const user = await requireApiPermission("audit:read");
    return jsonOk(await listAuditLogs(user.tenantId, 150));
  } catch (error) {
    return handleApiError(error);
  }
}
