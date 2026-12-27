import { z } from "zod";
import {
  assertDeleteProtection,
  handleApiError,
  jsonOk,
  parseJsonBody,
  requireApiPermission,
} from "@/src/lib/api-helpers";
import { hasPermission } from "@/src/lib/permissions";
import {
  cancelMixingOrder,
  executeMixingOrder,
  listMixingOrders,
} from "@/src/services/color-mixing.service";

const createSchema = z.object({
  branchId: z.string().min(1),
  warehouseId: z.string().min(1),
  formulaId: z.string().min(1),
  batchMultiplier: z.union([z.string(), z.number()]),
  orderDate: z.string().optional(),
  notes: z.string().max(400).nullable().optional(),
});

const deleteSchema = z.object({
  id: z.string().min(1),
  deletePassword: z.string(),
  reason: z.string(),
});

export async function GET(request: Request) {
  try {
    const user = await requireApiPermission("reports:mixing:read");
    const { searchParams } = new URL(request.url);
    const orders = await listMixingOrders(user.tenantId, {
      fromDate: searchParams.get("fromDate") || undefined,
      toDate: searchParams.get("toDate") || undefined,
      warehouseId: searchParams.get("warehouseId") || undefined,
    });
    const canSeeCosts = hasPermission(user.role, "costs:read");
    return jsonOk(
      canSeeCosts
        ? orders
        : orders.map((o) => ({
            ...o,
            actualUnitCost: "0",
            actualTotalCost: "0",
            lines: o.lines.map((l) => ({ ...l, unitCost: "0", totalCost: "0" })),
          })),
    );
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiPermission("mixing:manage");
    const body = await parseJsonBody(request, createSchema);
    return jsonOk(await executeMixingOrder(user.tenantId, user.id, body), 201);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireApiPermission("mixing:manage");
    const body = await parseJsonBody(request, deleteSchema);
    const reason = await assertDeleteProtection(user.tenantId, body.deletePassword, body.reason);
    return jsonOk(await cancelMixingOrder(user.tenantId, user.id, body.id, reason));
  } catch (error) {
    return handleApiError(error);
  }
}
