import { z } from "zod";
import { handleApiError, jsonOk, parseJsonBody, requireApiPermission } from "@/src/lib/api-helpers";
import { adjustStockCount } from "@/src/services/inventory.service";

const schema = z.object({
  warehouseId: z.string().min(1),
  itemId: z.string().min(1),
  actualQuantityBase: z.union([z.string(), z.number()]),
  unitCost: z.union([z.string(), z.number()]).optional(),
  reason: z.string().min(3, "سبب التسوية مطلوب"),
});

export async function POST(request: Request) {
  try {
    const user = await requireApiPermission("inventory:adjust");
    const body = await parseJsonBody(request, schema);
    return jsonOk(await adjustStockCount(user.tenantId, user.id, body), 201);
  } catch (error) {
    return handleApiError(error);
  }
}
