import { z } from "zod";
import { UserRole } from "@/app/generated/prisma/client";
import { handleApiError, jsonOk, parseJsonBody, requireApiPermission } from "@/src/lib/api-helpers";
import { createUser, listUsers } from "@/src/services/settings.service";

const createSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email(),
  password: z.string().min(6),
  role: z.nativeEnum(UserRole),
  branchId: z.string().nullable().optional(),
});

export async function GET() {
  try {
    const user = await requireApiPermission("users:manage");
    return jsonOk(await listUsers(user.tenantId));
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiPermission("users:manage");
    const body = await parseJsonBody(request, createSchema);
    return jsonOk(await createUser(user.tenantId, user.id, body), 201);
  } catch (error) {
    return handleApiError(error);
  }
}
