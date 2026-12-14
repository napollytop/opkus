import { MiddlewareHandler } from "hono";
import { AuthInstance, createAuth } from "../handlers/auth";

export type Role = "owner" | "cashier";

let auth = await createAuth();

type AuthUser = AuthInstance["$Infer"]["Session"]["user"] & {
  role?: Role | string;
};

type AuthSession = AuthInstance["$Infer"]["Session"]["session"];

export type AuthVariables = {
  user: AuthUser;
  session: AuthSession;
};

export const requireAuth: MiddlewareHandler<{
  Variables: AuthVariables;
}> = async (c, next) => {
  const sessionData = await auth.api.getSession({
    headers: c.req.raw.headers,
  });

  if (!sessionData?.user || !sessionData?.session) {
    return c.json(
      {
        succes: false,
        message: "unauthorized: sesi sudah berakhir atau tidak valid",
      },
      401,
    );
  }

  c.set("user", sessionData.user as AuthUser);
  c.set("session", sessionData.session);

  await next();
};

export const requiredRole = (
  ...allowedRoles: Role[]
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

    const userRole = user.role as Role | undefined;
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
