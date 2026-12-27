import { z } from "zod";
import { handleApiError, jsonOk, parseJsonBody, AppError } from "@/src/lib/api-helpers";
import { createSession, isSecureRequest, verifyPassword } from "@/src/lib/auth";
import { prisma } from "@/src/lib/db";

const loginSchema = z.object({
  email: z.string().email("البريد الإلكتروني غير صالح"),
  password: z.string().min(1, "كلمة المرور مطلوبة"),
});

export async function POST(request: Request) {
  try {
    const body = await parseJsonBody(request, loginSchema);
    const email = body.email.trim().toLowerCase();

    const user = await prisma.user.findFirst({
      where: { email, isActive: true },
      include: { tenant: { select: { id: true, name: true, isActive: true } } },
    });

    if (!user || !user.tenant.isActive) {
      throw new AppError("بيانات الدخول غير صحيحة", 401, "INVALID_CREDENTIALS");
    }

    const ok = await verifyPassword(body.password, user.passwordHash);
    if (!ok) {
      throw new AppError("بيانات الدخول غير صحيحة", 401, "INVALID_CREDENTIALS");
    }

    await createSession(user, { secure: isSecureRequest(request) });
    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    return jsonOk({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      tenantId: user.tenantId,
      tenantName: user.tenant.name,
      branchId: user.branchId,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
