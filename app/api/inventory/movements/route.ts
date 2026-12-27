import { handleApiError, jsonOk, requireApiPermission } from "@/src/lib/api-helpers";
import { hasPermission } from "@/src/lib/permissions";
import { listStockMovements } from "@/src/services/inventory.service";

export async function GET(request: Request) {
  try {
    const user = await requireApiPermission("inventory:read");
    const { searchParams } = new URL(request.url);
    const movements = await listStockMovements(user.tenantId, {
      warehouseId: searchParams.get("warehouseId") || undefined,
      itemId: searchParams.get("itemId") || undefined,
      fromDate: searchParams.get("fromDate") || undefined,
      toDate: searchParams.get("toDate") || undefined,
    });
    const canSeeCosts = hasPermission(user.role, "costs:read");
    return jsonOk(
      canSeeCosts
        ? movements
        : movements.map((m) => ({ ...m, unitCost: "0", totalCost: "0" })),
    );
  } catch (error) {
    return handleApiError(error);
  }
}
