import { UserRole } from "@/app/generated/prisma/client";

export const permissions = [
  "users:manage",
  "settings:manage",
  "fiscal-periods:manage",
  "accounts:manage",
  "journals:manage",
  "journals:reverse",
  "invoices:sales:read",
  "invoices:sales:create",
  "invoices:purchases:read",
  "invoices:purchases:create",
  "invoices:returns:create",
  "vouchers:receipts:read",
  "vouchers:receipts:create",
  "vouchers:payments:read",
  "vouchers:payments:create",
  "price-lists:read",
  "inventory:read",
  "inventory:manage",
  "inventory:adjust",
  "inventory:transfer",
  "mixing:manage",
  "costs:read",
  "profits:read",
  "reports:financial:read",
  "reports:inventory:read",
  "reports:sales:read",
  "reports:mixing:read",
  "audit:read",
] as const;

export type Permission = (typeof permissions)[number];

export const rolePermissions: Record<UserRole, readonly Permission[]> = {
  [UserRole.ADMIN]: permissions,
  [UserRole.ACCOUNTANT]: [
    "accounts:manage",
    "journals:manage",
    "journals:reverse",
    "invoices:sales:read",
    "invoices:sales:create",
    "invoices:purchases:read",
    "invoices:purchases:create",
    "invoices:returns:create",
    "vouchers:receipts:read",
    "vouchers:receipts:create",
    "vouchers:payments:read",
    "vouchers:payments:create",
    "inventory:read",
    "costs:read",
    "profits:read",
    "reports:financial:read",
    "reports:inventory:read",
    "reports:sales:read",
    "reports:mixing:read",
    "audit:read",
  ],
  [UserRole.CASHIER]: [
    "invoices:sales:read",
    "invoices:sales:create",
    "vouchers:receipts:read",
    "vouchers:receipts:create",
    "price-lists:read",
  ],
  [UserRole.STOREKEEPER]: [
    "inventory:read",
    "inventory:manage",
    "inventory:adjust",
    "inventory:transfer",
    "mixing:manage",
    "reports:inventory:read",
    "reports:mixing:read",
  ],
  [UserRole.AUDITOR]: [
    "reports:financial:read",
    "reports:inventory:read",
    "reports:sales:read",
    "reports:mixing:read",
    "audit:read",
  ],
};

export class PermissionError extends Error {
  readonly code = "FORBIDDEN";
  readonly status = 403;

  constructor(message = "You do not have permission to perform this action") {
    super(message);
    this.name = "PermissionError";
  }
}

export function hasPermission(
  role: UserRole,
  permission: Permission,
): boolean {
  return rolePermissions[role].includes(permission);
}

export function assertPermission(
  role: UserRole,
  permission: Permission,
): void {
  if (!hasPermission(role, permission)) {
    throw new PermissionError();
  }
}
