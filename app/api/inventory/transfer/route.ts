import { z } from "zod";
import { handleApiError, jsonOk, parseJsonBody, requireApiPermission } from "@/src/lib/api-helpers";
import { transferStock } from "@/src/services/inventory.service";

const schema = z.object({
  sourceWarehouseId: z.string().min(1),
  destinationWarehouseId: z.string().min(1),
  itemId: z.string().min(1),
  unitId: z.string().optional(),
  quantity: z.union([z.string(), z.number()]),
  reason: z.string().min(3, "سبب التحويل مطلوب"),
});

export async function POST(request: Request) {
  try {
    const user = await requireApiPermission("inventory:transfer");
    const body = await parseJsonBody(request, schema);
    return jsonOk(await transferStock(user.tenantId, user.id, body), 201);
  } catch (error) {
    return handleApiError(error);
  }
}
