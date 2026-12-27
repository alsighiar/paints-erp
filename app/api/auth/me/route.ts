import { handleApiError, jsonOk } from "@/src/lib/api-helpers";
import { requireAuth } from "@/src/lib/auth";
import { prisma } from "@/src/lib/db";

export async function GET() {
  try {
    const user = await requireAuth();
    const [dbUser, tenant, settings] = await Promise.all([
      prisma.user.findUnique({
        where: { id: user.id },
        select: { branchId: true, branch: { select: { name: true } } },
      }),
      prisma.tenant.findUnique({
        where: { id: user.tenantId },
        select: { id: true, name: true },
      }),
      prisma.tenantSettings.findUnique({
        where: { tenantId: user.tenantId },
        select: { companyName: true, currencyCode: true, idleTimeoutMinutes: true },
      }),
    ]);

    return jsonOk({
      ...user,
      branchId: dbUser?.branchId ?? null,
      branchName: dbUser?.branch?.name ?? null,
      tenantName: settings?.companyName ?? tenant?.name ?? "ERP",
      currencyCode: settings?.currencyCode ?? "EGP",
      idleTimeoutMinutes: settings?.idleTimeoutMinutes ?? 30,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
