import type { Context } from "hono";
import { createAuth } from "./auth";

export async function signInHandler(c: Context) {
  try {
    const auth = await createAuth();
    const body = await c.req.json<{ email?: string; password?: string }>().catch(() => null);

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

    const bearerSessionToken = signInRes.headers.get("set-auth-token") ?? data?.token;
    if (!bearerSessionToken) {
      return c.json(
        {
          error: "gagal membuat sesi login",
        },
        500,
      );
    }

    const jwtRes = await auth.api.getToken({
      headers: new Headers({
        Authorization: `Bearer ${bearerSessionToken}`,
      }),
    });

    if (!jwtRes?.token) {
      return c.json(
        {
          error: "gagal menerbitkan token JWT",
        },
        500,
      );
    }

    return c.json(
      {
        message: "login berhasil",
        token: jwtRes.token,
        data: {
          ...data,
          token: jwtRes.token,
          sessionToken: data?.token,
        },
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
