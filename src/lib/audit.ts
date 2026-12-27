import { Prisma, type PrismaClient } from "@/app/generated/prisma/client";
import { prisma } from "./db";

type AuditClient = Pick<Prisma.TransactionClient, "auditLog">;

export type LogAuditInput = {
  tenantId: string;
  userId?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  oldValue?: Prisma.InputJsonValue | null;
  newValue?: Prisma.InputJsonValue | null;
  reason?: string | null;
};

function jsonValue(
  value: Prisma.InputJsonValue | null | undefined,
): Prisma.InputJsonValue | typeof Prisma.JsonNull | undefined {
  if (value === null) {
    return Prisma.JsonNull;
  }
  return value;
}

export async function logAudit(
  input: LogAuditInput,
  client: AuditClient | PrismaClient = prisma,
): Promise<void> {
  await client.auditLog.create({
    data: {
      tenantId: input.tenantId,
      userId: input.userId ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      reason: input.reason ?? null,
      ...(input.oldValue === undefined
        ? {}
        : { oldValue: jsonValue(input.oldValue) }),
      ...(input.newValue === undefined
        ? {}
        : { newValue: jsonValue(input.newValue) }),
    },
  });
}
