import { z } from "zod";
import {
  assertDeleteProtection,
  handleApiError,
  jsonOk,
  parseJsonBody,
  requireApiPermission,
} from "@/src/lib/api-helpers";
import { reverseJournalEntry } from "@/src/services/accounting.service";

const schema = z.object({
  id: z.string().min(1),
  deletePassword: z.string(),
  reason: z.string(),
});

export async function POST(request: Request) {
  try {
    const user = await requireApiPermission("journals:reverse");
    const body = await parseJsonBody(request, schema);
    const reason = await assertDeleteProtection(user.tenantId, body.deletePassword, body.reason);
    return jsonOk(await reverseJournalEntry(user.tenantId, user.id, body.id, reason));
  } catch (error) {
    return handleApiError(error);
  }
}
