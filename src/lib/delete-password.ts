import { compare } from "bcryptjs";
import { prisma } from "./db";

export async function verifyDeletePassword(
  tenantId: string,
  plainPassword: string,
): Promise<boolean> {
  if (!tenantId || !plainPassword) {
    return false;
  }

  const settings = await prisma.tenantSettings.findUnique({
    where: { tenantId },
    select: { deletePasswordHash: true },
  });

  if (!settings) {
    return false;
  }

  return compare(plainPassword, settings.deletePasswordHash);
}
