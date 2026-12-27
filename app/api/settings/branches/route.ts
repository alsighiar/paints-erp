import { z } from "zod";
import { handleApiError, jsonOk, parseJsonBody, requireApiPermission } from "@/src/lib/api-helpers";
import { requireAuth } from "@/src/lib/auth";
import { createBranch, listBranches } from "@/src/services/settings.service";

const createSchema = z.object({
  code: z.string().min(1).max(30),
  name: z.string().min(1).max(120),
  address: z.string().max(250).nullable().optional(),
  phone: z.string().max(50).nullable().optional(),
});

export async function GET() {
  try {
    const user = await requireAuth();
    return jsonOk(await listBranches(user.tenantId));
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiPermission("settings:manage");
    const body = await parseJsonBody(request, createSchema);
    return jsonOk(await createBranch(user.tenantId, user.id, body), 201);
  } catch (error) {
    return handleApiError(error);
  }
}
