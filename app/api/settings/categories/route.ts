import { z } from "zod";
import { handleApiError, jsonOk, parseJsonBody, requireApiPermission } from "@/src/lib/api-helpers";
import { requireAuth } from "@/src/lib/auth";
import { createCategory, listCategories } from "@/src/services/settings.service";

const createSchema = z.object({
  code: z.string().min(1).max(30),
  name: z.string().min(1).max(100),
});

export async function GET() {
  try {
    const user = await requireAuth();
    return jsonOk(await listCategories(user.tenantId));
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiPermission("inventory:manage");
    const body = await parseJsonBody(request, createSchema);
    return jsonOk(await createCategory(user.tenantId, user.id, body), 201);
  } catch (error) {
    return handleApiError(error);
  }
}
