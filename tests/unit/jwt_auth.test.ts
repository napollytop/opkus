import { beforeAll, describe, expect, mock, test } from "bun:test";
import { memoryAdapter } from "better-auth/adapters/memory";
import { Hono } from "hono";

const dbStore = {
  user: [] as Record<string, unknown>[],
  session: [] as Record<string, unknown>[],
  account: [] as Record<string, unknown>[],
  verification: [] as Record<string, unknown>[],
  jwks: [] as Record<string, unknown>[],
};

mock.module("../../src/database/db", () => ({
  ConnectDB: async () => {},
  getAuthDb: async () => ({}),
}));

mock.module("better-auth/adapters/mongodb", () => ({
  mongodbAdapter: () => memoryAdapter(dbStore),
}));

const { default: authRoute } = await import("../../src/routes/auth.route");
const { createAuth } = await import("../../src/handlers/auth");

const app = new Hono();
app.route("/api", authRoute);

describe("JWT Authentication & RBAC", () => {
  let ownerToken = "";
  let cashierToken = "";
  let createdCashierId = "";

  beforeAll(async () => {
    const auth = await createAuth();

    await auth.api.createUser({
      body: {
        name: "Ibu Nia",
        email: "owner@warkus.com",
        password: "password123",
        role: "admin",
        data: { staffRole: "owner" },
      },
    });

    await auth.api.createUser({
      body: {
        name: "Kasir Satu",
        email: "kasir@warkus.com",
        password: "password123",
        role: "user",
        data: { staffRole: "cashier" },
      },
    });
  });

  test("POST /api/login issues a 3-part JWT without setting cookie", async () => {
    const res = await app.request("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "owner@warkus.com",
        password: "password123",
      }),
    });

    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      message: string;
      token: string;
      data: { token: string; user: { staffRole: string } };
    };

    expect(json.message).toBe("login berhasil");
    expect(json.token.split(".")).toHaveLength(3);
    expect(json.data.token).toBe(json.token);
    expect(json.data.user.staffRole).toBe("owner");
    expect(res.headers.get("set-cookie")).toBeNull();

    const rawSessionToken = (json.data as { sessionToken?: string }).sessionToken;
    if (rawSessionToken) {
      const cookieOnlyDelete = await app.request("/api/hapus-kasir/some-id", {
        method: "DELETE",
        headers: { Cookie: `better-auth.session_token=${rawSessionToken}` },
      });
      expect(cookieOnlyDelete.status).toBe(401);

      const opaqueBearerRes = await app.request("/api/me", {
        headers: { Authorization: `Bearer ${rawSessionToken}` },
      });
      expect(opaqueBearerRes.status).toBe(401);
    }

    ownerToken = json.token;
  });

  test("GET /api/jwks exposes public keys", async () => {
    const res = await app.request("/api/jwks");
    expect(res.status).toBe(200);
    const json = (await res.json()) as { keys: unknown[] };
    expect(Array.isArray(json.keys)).toBe(true);
    expect(json.keys.length).toBeGreaterThan(0);
  });

  test("GET /api/me accepts Bearer JWT and rejects invalid/missing JWT", async () => {
    const noAuth = await app.request("/api/me");
    expect(noAuth.status).toBe(401);

    const badJwt = await app.request("/api/me", {
      headers: { Authorization: "Bearer invalid.jwt.token" },
    });
    expect(badJwt.status).toBe(401);

    const validRes = await app.request("/api/me", {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(validRes.status).toBe(200);
    const json = (await validRes.json()) as {
      user: { email: string; staffRole: string };
    };
    expect(json.user.email).toBe("owner@warkus.com");
    expect(json.user.staffRole).toBe("owner");
  });

  test("RBAC blocks cashier on owner-only endpoints using JWT", async () => {
    const loginRes = await app.request("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "kasir@warkus.com",
        password: "password123",
      }),
    });
    expect(loginRes.status).toBe(200);
    const loginJson = (await loginRes.json()) as { token: string };
    cashierToken = loginJson.token;

    const forbiddenRes = await app.request("/api/get-kasir", {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    expect(forbiddenRes.status).toBe(403);
  });

  test("Owner can CRUD cashier accounts using Bearer JWT only", async () => {
    const createRes = await app.request("/api/tambah-kasir", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        name: "Kasir Baru",
        email: "kasir2@warkus.com",
        password: "password123",
      }),
    });
    expect(createRes.status).toBe(201);
    const createJson = (await createRes.json()) as {
      data: { user: { id: string; email: string } };
    };
    createdCashierId = createJson.data.user.id;
    expect(createJson.data.user.email).toBe("kasir2@warkus.com");

    const listRes = await app.request("/api/get-kasir", {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      data: { id: string; name: string; email: string }[];
    };
    expect(listJson.data.some((u) => u.id === createdCashierId)).toBe(true);

    const editRes = await app.request(`/api/edit-kasir/${createdCashierId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ name: "Kasir Baru Edited" }),
    });
    expect(editRes.status).toBe(200);
    const editJson = (await editRes.json()) as { data: { name: string } };
    expect(editJson.data.name).toBe("Kasir Baru Edited");

    const deleteRes = await app.request(`/api/hapus-kasir/${createdCashierId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(deleteRes.status).toBe(200);
  });

  test("POST /api/logout revokes JWT and rejects cookie-only or malformed auth", async () => {
    const noTokenDelete = await app.request(`/api/hapus-kasir/some-id`, {
      method: "DELETE",
      headers: { Cookie: "better-auth.session_token=fake-cookie" },
    });
    expect(noTokenDelete.status).toBe(401);

    const malformedAuth = await app.request("/api/me", {
      headers: { Authorization: "Bearer not-a-jwt" },
    });
    expect(malformedAuth.status).toBe(401);

    const res = await app.request("/api/logout", {
      method: "POST",
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toBeNull();
    const json = (await res.json()) as { message: string };
    expect(json.message).toBe("logout berhasil");

    const afterLogout = await app.request("/api/me", {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(afterLogout.status).toBe(401);
  });
});
