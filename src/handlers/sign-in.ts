import type { Context } from "hono";
import { createAuth } from "./auth";

export async function signInHandler(c: Context) {
  try {
    const auth = await createAuth();
    const body = await c.req.json<{ email?: string; password?: string }>();

    const email = body?.email?.trim().toLowerCase();
    const password = body?.password;

    if (!email || !password) {
      return c.json(
        {
          error: "email dan password wajib diisi",
        },
        400,
      );
    }

    const signInRes = await auth.api.signInEmail({
      body: {
        email,
        password,
      },
      asResponse: true,
    });

    const data = await signInRes.json();

    // Wajib cek status HTTP karena asResponse: true tidak melempar exception saat 401
    if (!signInRes.ok) {
      return c.json(
        {
          error: data?.message || "email atau password tidak valid",
        },
        signInRes.status as 400 | 401,
      );
    }

    const setCookie = signInRes.headers.get("set-cookie");
    if (setCookie) {
      c.header("Set-Cookie", setCookie);
    }

    return c.json(
      {
        message: "login berhasil",
        data,
      },
      200,
    );
  } catch (err) {
    console.error("SignIn error:", err);
    return c.json(
      {
        error: "email atau password tidak valid",
      },
      401,
    );
  }
}
