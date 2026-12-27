import { z } from "zod";
import { handleApiError, jsonOk, parseJsonBody, requireApiPermission } from "@/src/lib/api-helpers";
import { changeDeletePassword } from "@/src/services/settings.service";

const schema = z.object({
  currentPassword: z.string().min(1, "كلمة المرور الحالية مطلوبة"),
  newPassword: z.string().min(6, "كلمة المرور الجديدة 6 أحرف على الأقل"),
});

export async function POST(request: Request) {
  try {
    const user = await requireApiPermission("settings:manage");
    const body = await parseJsonBody(request, schema);
    const result = await changeDeletePassword(
      user.tenantId,
      user.id,
      body.currentPassword,
      body.newPassword,
    );
    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
