import { NextResponse } from "next/server";
import { ZodError, type ZodType } from "zod";
import { Prisma, type UserRole } from "@/app/generated/prisma/client";
import { AuthError, requireAuth, type AuthenticatedUser } from "./auth";
import { verifyDeletePassword } from "./delete-password";
import { PermissionError, assertPermission, type Permission } from "./permissions";

export class AppError extends Error {
  constructor(
    message: string,
    public readonly status: number = 400,
    public readonly code: string = "BAD_REQUEST",
  ) {
    super(message);
    this.name = "AppError";
  }
}

export async function requireApiPermission(
  permission: Permission,
): Promise<AuthenticatedUser> {
  const user = await requireAuth();
  assertPermission(user.role, permission);
  return user;
}

export async function requireApiRole(
  ...roles: [UserRole, ...UserRole[]]
): Promise<AuthenticatedUser> {
  const user = await requireAuth();
  if (!roles.includes(user.role)) {
    throw new AuthError("ليست لديك صلاحية لتنفيذ هذا الإجراء", 403, "FORBIDDEN");
  }
  return user;
}

export async function assertDeleteProtection(
  tenantId: string,
  deletePassword: string | undefined | null,
  reason: string | undefined | null,
): Promise<string> {
  const trimmedReason = (reason ?? "").trim();
  if (!trimmedReason || trimmedReason.length < 3) {
    throw new AppError("يجب إدخال سبب واضح للحذف أو الإلغاء (3 أحرف على الأقل)", 400, "REASON_REQUIRED");
  }
  if (!deletePassword || !deletePassword.trim()) {
    throw new AppError("كلمة مرور الحذف مطلوبة لإتمام هذا الإجراء", 400, "DELETE_PASSWORD_REQUIRED");
  }
  const ok = await verifyDeletePassword(tenantId, deletePassword);
  if (!ok) {
    throw new AppError("كلمة مرور الحذف غير صحيحة", 403, "INVALID_DELETE_PASSWORD");
  }
  return trimmedReason;
}

export async function parseJsonBody<T>(
  request: Request,
  schema: ZodType<T>,
): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new AppError("بيانات الطلب غير صالحة (JSON)", 400, "INVALID_JSON");
  }
  return schema.parse(raw);
}

export function serializeValue<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value, (_key, v) => {
      if (v && typeof v === "object" && typeof v.toFixed === "function" && "d" in v && "s" in v && "e" in v) {
        return v.toString();
      }
      if (typeof v === "bigint") {
        return v.toString();
      }
      return v;
    }),
  ) as T;
}

export function jsonOk<T>(data: T, status = 200): NextResponse {
  return NextResponse.json(serializeValue({ ok: true, data }), { status });
}

export function handleApiError(error: unknown): NextResponse {
  if (error instanceof AppError) {
    return NextResponse.json(
      { ok: false, error: error.message, code: error.code },
      { status: error.status },
    );
  }
  if (error instanceof AuthError) {
    return NextResponse.json(
      { ok: false, error: error.message, code: error.code },
      { status: error.status },
    );
  }
  if (error instanceof PermissionError) {
    return NextResponse.json(
      { ok: false, error: "ليست لديك صلاحية لتنفيذ هذا الإجراء", code: error.code },
      { status: error.status },
    );
  }
  if (error instanceof ZodError) {
    const first = error.issues[0];
    return NextResponse.json(
      {
        ok: false,
        error: first ? `${first.path.join(".") || "حقل"}: ${first.message}` : "بيانات غير صالحة",
        code: "VALIDATION_ERROR",
        issues: error.issues,
      },
      { status: 400 },
    );
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      return NextResponse.json(
        { ok: false, error: "القيمة المدخلة مستخدمة بالفعل (تكرار غير مسموح)", code: "DUPLICATE" },
        { status: 409 },
      );
    }
    if (error.code === "P2003") {
      return NextResponse.json(
        { ok: false, error: "لا يمكن إتمام العملية لوجود سجلات مرتبطة أو مرجع غير صالح", code: "FK_VIOLATION" },
        { status: 409 },
      );
    }
    if (error.code === "P2025") {
      return NextResponse.json(
        { ok: false, error: "السجل المطلوب غير موجود", code: "NOT_FOUND" },
        { status: 404 },
      );
    }
  }
  if (error instanceof RangeError) {
    return NextResponse.json(
      { ok: false, error: error.message, code: "RANGE_ERROR" },
      { status: 400 },
    );
  }
  if (
    error &&
    typeof error === "object" &&
    "digest" in error &&
    (error.digest === "NEXT_PRERENDER_INTERRUPTED" ||
      error.digest === "HANGING_PROMISE_REJECTION" ||
      String(error.digest).startsWith("NEXT_HTTP_ERROR_FALLBACK"))
  ) {
    throw error;
  }

  console.error("[API ERROR]", error);
  return NextResponse.json(
    { ok: false, error: "حدث خطأ غير متوقع في الخادم", code: "INTERNAL_ERROR" },
    { status: 500 },
  );
}
