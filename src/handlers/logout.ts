import type { Context } from "hono";
import { createAuth } from "./auth";

export async function logoutHandler(c: Context) {
  try {
    const auth = await createAuth();

    const res = await auth.api.signOut({
      headers: c.req.raw.headers,
      asResponse: true,
    });

    const setCookie = res.headers.get("set-cookie");
    if (setCookie) {
      c.header("Set-Cookie", setCookie);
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
