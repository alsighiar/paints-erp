import { handleApiError, jsonOk, requireApiPermission } from "@/src/lib/api-helpers";
import { hasPermission } from "@/src/lib/permissions";
import { getExecutiveAnalytics } from "@/src/services/analytics.service";

export async function GET() {
  try {
    const user = await requireApiPermission("reports:inventory:read");
    const includeCosts = hasPermission(user.role, "costs:read");
    const analytics = await getExecutiveAnalytics(user.tenantId, { includeCosts });
    return jsonOk(analytics);
  } catch (error) {
    return handleApiError(error);
  }
}
