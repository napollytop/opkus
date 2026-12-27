import { MiddlewareHandler } from "hono";
import { AuthInstance, createAuth } from "../handlers/auth";

export type staffRole = "owner" | "cashier";

export type AuthUser = AuthInstance["$Infer"]["Session"]["user"] & {
  staffRole?: staffRole;
};

export type AuthSession = AuthInstance["$Infer"]["Session"]["session"];

export type AuthVariables = {
  user: AuthUser;
  session: AuthSession | null;
  jwtPayload?: Record<string, unknown>;
};

function extractBearerToken(authHeader?: string | null): string | null {
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

function resolveStaffRole(user: AuthUser): staffRole | undefined {
  if (user.staffRole === "owner" || user.staffRole === "cashier") {
    return user.staffRole;
  }
  if (user.role === "owner" || user.role === "cashier") {
    return user.role;
  }
  return undefined;
}

export const requireAuth: MiddlewareHandler<{
  Variables: AuthVariables;
}> = async (c, next) => {
  const bearerToken = extractBearerToken(c.req.header("Authorization"));

  if (!bearerToken || bearerToken.split(".").length !== 3) {
    return c.json(
      {
        success: false,
        message: "unauthorized: token JWT tidak ditemukan atau format tidak valid",
      },
      401,
    );
  }

  try {
    const auth = await createAuth();
    const verified = await auth.api.verifyJWT({
      body: { token: bearerToken },
    });

    if (!verified?.payload) {
      return c.json(
        {
          success: false,
          message: "unauthorized: session kamu sudah kedaluwarsa",
        },
        401,
      );
    }

    const payload = verified.payload;
    if (typeof payload.sid !== "string" || !payload.sid) {
      return c.json(
        {
          success: false,
          message: "unauthorized: sesi JWT tidak valid",
        },
        401,
      );
    }

    const ctx = await auth.$context;
    const activeSession = (await ctx.adapter.findOne({
      model: "session",
      where: [{ field: "id", value: payload.sid }],
    })) as AuthSession | null;

    if (!activeSession || new Date(activeSession.expiresAt) <= new Date()) {
      return c.json(
        {
          success: false,
          message: "unauthorized: sesi sudah berakhir atau tidak valid",
        },
        401,
      );
    }

    const staffRoleValue =
      payload.staffRole === "owner" || payload.staffRole === "cashier"
        ? payload.staffRole
        : payload.role === "owner" || payload.role === "cashier"
          ? payload.role
          : undefined;

    const user = {
      id: String(payload.id ?? payload.sub),
      email: typeof payload.email === "string" ? payload.email : "",
      name: typeof payload.name === "string" ? payload.name : "",
      emailVerified: Boolean(payload.emailVerified ?? true),
      createdAt: new Date(),
      updatedAt: new Date(),
      role: typeof payload.role === "string" ? payload.role : undefined,
      staffRole: staffRoleValue,
    } as AuthUser;

    c.set("user", user);
    c.set("session", activeSession);
    c.set("jwtPayload", payload);

    await next();
  } catch {
    return c.json(
      {
        success: false,
        message: "unauthorized: token JWT tidak valid atau sudah kedaluwarsa",
      },
      401,
    );
  }
};

export const requiredRole = (
  ...allowedRoles: staffRole[]
): MiddlewareHandler<{ Variables: AuthVariables }> => {
  return async (c, next) => {
    const user = c.get("user");

    if (!user) {
      return c.json(
        {
          success: false,
          message: "unauthorized: data atau user tidak di temukan",
        },
        401,
      );
    }

    const userRole = resolveStaffRole(user);
    if (!userRole || !allowedRoles.includes(userRole)) {
      return c.json(
        {
          success: false,
          message:
            "Forbidden: kamu tidak memiliki akses untuk mengakses halaman ini",
        },
        403,
      );
    }

    await next();
  };
};
