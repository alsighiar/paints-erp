import { z } from "zod";
import { JournalEntryStatus } from "@/app/generated/prisma/client";
import { handleApiError, jsonOk, parseJsonBody, requireApiPermission } from "@/src/lib/api-helpers";
import { createManualJournalEntry, listJournalEntries } from "@/src/services/accounting.service";

const createSchema = z.object({
  branchId: z.string().nullable().optional(),
  entryDate: z.string().min(8),
  description: z.string().min(2).max(400),
  lines: z
    .array(
      z.object({
        accountId: z.string().min(1),
        partyId: z.string().nullable().optional(),
        description: z.string().nullable().optional(),
        debit: z.union([z.string(), z.number()]),
        credit: z.union([z.string(), z.number()]),
      }),
    )
    .min(2),
});

export async function GET(request: Request) {
  try {
    const user = await requireApiPermission("reports:financial:read");
    const { searchParams } = new URL(request.url);
    const statusParam = searchParams.get("status");
    const status =
      statusParam && statusParam in JournalEntryStatus ? (statusParam as JournalEntryStatus) : undefined;
    return jsonOk(
      await listJournalEntries(user.tenantId, {
        fromDate: searchParams.get("fromDate") || undefined,
        toDate: searchParams.get("toDate") || undefined,
        status,
      }),
    );
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireApiPermission("journals:manage");
    const body = await parseJsonBody(request, createSchema);
    return jsonOk(await createManualJournalEntry(user.tenantId, user.id, body), 201);
  } catch (error) {
    return handleApiError(error);
  }
}
