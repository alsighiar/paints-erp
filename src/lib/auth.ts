import { compare, hash } from "bcryptjs";
import { errors, jwtVerify, SignJWT } from "jose";
import { cookies } from "next/headers";
import { z } from "zod";
import { UserRole, type User } from "@/app/generated/prisma/client";
import { prisma } from "./db";

export const SESSION_COOKIE = "paints_erp_session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 8;
const SESSION_ISSUER = "paints-erp";
const SESSION_AUDIENCE = "paints-erp-app";

const sessionPayloadSchema = z.object({
  userId: z.string().min(1),
  tenantId: z.string().min(1),
  role: z.nativeEnum(UserRole),
});

export type AuthenticatedUser = {
  id: string;
  tenantId: string;
  name: string;
  email: string;
  role: UserRole;
};

export class AuthError extends Error {
  constructor(
    message: string,
    public readonly status: 401 | 403,
    public readonly code: "UNAUTHENTICATED" | "FORBIDDEN",
  ) {
    super(message);
    this.name = "AuthError";
  }
}

function getSessionSecret(): Uint8Array {
  const secret =
    process.env.SESSION_SECRET ??
    process.env.JWT_SECRET ??
    process.env.AUTH_SECRET;
  if (!secret || Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error(
      "SESSION_SECRET, JWT_SECRET, or AUTH_SECRET must contain at least 32 bytes",
    );
  }

  return new TextEncoder().encode(secret);
}

export async function hashPassword(plainPassword: string): Promise<string> {
  if (!plainPassword) {
    throw new TypeError("Password must not be empty");
  }
  return hash(plainPassword, 12);
}

export async function verifyPassword(
  plainPassword: string,
  passwordHash: string,
): Promise<boolean> {
  if (!plainPassword || !passwordHash) {
    return false;
  }
  return compare(plainPassword, passwordHash);
}

export async function createSession(
  user: Pick<User, "id" | "tenantId" | "role">,
  options?: { secure?: boolean },
): Promise<void> {
  const token = await new SignJWT({
    userId: user.id,
    tenantId: user.tenantId,
    role: user.role,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(SESSION_ISSUER)
    .setAudience(SESSION_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(getSessionSecret());

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: options?.secure ?? process.env.COOKIE_SECURE === "true",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export function isSecureRequest(request: Request): boolean {
  if (process.env.COOKIE_SECURE === "true") return true;
  const proto = request.headers.get("x-forwarded-proto");
  if (proto) return proto.split(",")[0].trim() === "https";
  return request.url.startsWith("https://");
}

export async function deleteSession(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE);
}

export async function requireAuth(): Promise<AuthenticatedUser> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) {
    throw new AuthError("Authentication is required", 401, "UNAUTHENTICATED");
  }

  const secret = getSessionSecret();
  let verifiedPayload: Record<string, unknown>;
  try {
    const verified = await jwtVerify(token, secret, {
      algorithms: ["HS256"],
      issuer: SESSION_ISSUER,
      audience: SESSION_AUDIENCE,
    });
    verifiedPayload = verified.payload;
  } catch (error) {
    if (error instanceof errors.JOSEError) {
      throw new AuthError(
        "Session is invalid or expired",
        401,
        "UNAUTHENTICATED",
      );
    }
    throw error;
  }

  const parsedPayload = sessionPayloadSchema.safeParse(verifiedPayload);
  if (!parsedPayload.success) {
    throw new AuthError("Session is invalid or expired", 401, "UNAUTHENTICATED");
  }
  const payload = parsedPayload.data;

  const user = await prisma.user.findUnique({
    where: {
      tenantId_id: {
        tenantId: payload.tenantId,
        id: payload.userId,
      },
    },
    select: {
      id: true,
      tenantId: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
    },
  });

  if (!user || !user.isActive || user.role !== payload.role) {
    throw new AuthError("Session is no longer valid", 401, "UNAUTHENTICATED");
  }

  return {
    id: user.id,
    tenantId: user.tenantId,
    name: user.name,
    email: user.email,
    role: user.role,
  };
}

export async function getOptionalAuth(): Promise<AuthenticatedUser | null> {
  try {
    return await requireAuth();
  } catch (error) {
    if (error instanceof AuthError) {
      return null;
    }
    throw error;
  }
}

export async function requireRole(
  ...allowedRoles: [UserRole, ...UserRole[]]
): Promise<AuthenticatedUser> {
  const user = await requireAuth();
  if (!allowedRoles.includes(user.role)) {
    throw new AuthError(
      "You do not have permission to access this resource",
      403,
      "FORBIDDEN",
    );
  }
  return user;
}
