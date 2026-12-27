import type { Context } from "hono";
import { createAuth } from "./auth";
import type { AuthVariables } from "../middlewares/auth.middleware";

export async function logoutHandler(c: Context<{ Variables: AuthVariables }>) {
  try {
    const auth = await createAuth();
    const jwtPayload = c.get("jwtPayload");

    if (jwtPayload && typeof jwtPayload.sid === "string") {
      const ctx = await auth.$context;
      await ctx.adapter.delete({
        model: "session",
        where: [{ field: "id", value: jwtPayload.sid }],
      });
    }

    return c.json(
      {
        message: "logout berhasil",
      },
      200,
    );
  } catch (error) {
    console.error("logout error: ", error);
    return c.json(
      {
        error: "gagal melakukan logout",
      },
      500,
    );
  }
}
