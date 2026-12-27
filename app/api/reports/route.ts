import { AppError, handleApiError, jsonOk, requireApiPermission } from "@/src/lib/api-helpers";
import { hasPermission } from "@/src/lib/permissions";
import {
  reportColorMixingCosts,
  reportPartyStatements,
  reportSalesPurchases,
  reportStockBalances,
  reportTreasury,
  reportTrialBalance,
} from "@/src/services/reports.service";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const type = searchParams.get("type") ?? "stock";
    const filters = {
      fromDate: searchParams.get("fromDate") || undefined,
      toDate: searchParams.get("toDate") || undefined,
      branchId: searchParams.get("branchId") || undefined,
      warehouseId: searchParams.get("warehouseId") || undefined,
      partyId: searchParams.get("partyId") || undefined,
      mode: (searchParams.get("mode") === "detailed" ? "detailed" : "summary") as "summary" | "detailed",
    };

    switch (type) {
      case "treasury": {
        const user = await requireApiPermission("reports:financial:read");
        return jsonOk(await reportTreasury(user.tenantId, filters));
      }
      case "stock": {
        const user = await requireApiPermission("reports:inventory:read");
        return jsonOk(
          await reportStockBalances(user.tenantId, filters, hasPermission(user.role, "costs:read")),
        );
      }
      case "sales": {
        const user = await requireApiPermission("reports:sales:read");
        return jsonOk(await reportSalesPurchases(user.tenantId, filters));
      }
      case "parties": {
        const user = await requireApiPermission("reports:financial:read");
        return jsonOk(await reportPartyStatements(user.tenantId, filters));
      }
      case "mixing": {
        const user = await requireApiPermission("reports:mixing:read");
        return jsonOk(await reportColorMixingCosts(user.tenantId, filters));
      }
      case "trial-balance": {
        const user = await requireApiPermission("reports:financial:read");
        return jsonOk(await reportTrialBalance(user.tenantId, filters));
      }
      default:
        throw new AppError("نوع التقرير غير صالح", 400, "INVALID_REPORT_TYPE");
    }
  } catch (error) {
    return handleApiError(error);
  }
}
