import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from "bun:test";
import { memoryAdapter } from "better-auth/adapters/memory";
import { Hono } from "hono";
import { Types } from "mongoose";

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
const { default: pengeluaranRoutes } = await import(
  "../../src/routes/pengeluaran.routes"
);
const { createAuth } = await import("../../src/handlers/auth");
const { PengeluaranModel } = await import("../../src/models/pengeluaran");
const {
  buildPengeluaranQuery,
  parseDateInput,
  PengeluaranError,
  validateNominal,
  validatePengeluaranCreate,
  validatePengeluaranUpdate,
} = await import("../../src/services/pengeluaran.service");

type MockPengeluaran = {
  _id: Types.ObjectId;
  id_user: string;
  tanggal: Date;
  kategori: string;
  nominal: number;
  keterangan?: string;
  createdAt: Date;
  updatedAt: Date;
};

const app = new Hono();
app.route("/api", authRoute);
app.route("/api/v1/", pengeluaranRoutes);

describe("pengeluaran validation helpers", () => {
  test("validates nominal > 0 integer", () => {
    expect(validateNominal(25000)).toBe(25000);
    expect(() => validateNominal(0)).toThrow(PengeluaranError);
    expect(() => validateNominal(-5000)).toThrow(PengeluaranError);
    expect(() => validateNominal(1000.5)).toThrow(PengeluaranError);
    expect(() => validateNominal("10000")).toThrow(PengeluaranError);
  });

  test("parses YYYY-MM-DD and rejects invalid calendar dates", () => {
    expect(parseDateInput("2026-12-27", "tanggal").toISOString()).toBe(
      "2026-12-27T00:00:00.000Z",
    );
    expect(
      parseDateInput("2026-12-27", "selesai", { endOfDay: true }).toISOString(),
    ).toBe("2026-12-27T23:59:59.999Z");
    expect(() => parseDateInput("2026-02-30", "tanggal")).toThrow(
      PengeluaranError,
    );
    expect(() => parseDateInput("bukan-tanggal", "tanggal")).toThrow(
      PengeluaranError,
    );
  });

  test("validates create/update and date range order", () => {
    const created = validatePengeluaranCreate({
      tanggal: "2026-12-27",
      kategori: " Gas LPG ",
      nominal: 22000,
      keterangan: " Isi ulang 3kg ",
    });
    expect(created.kategori).toBe("Gas LPG");
    expect(created.keterangan).toBe("Isi ulang 3kg");

    expect(() => validatePengeluaranUpdate({})).toThrow(PengeluaranError);
    expect(() =>
      buildPengeluaranQuery({ mulai: "2026-12-28", selesai: "2026-12-27" }),
    ).toThrow(PengeluaranError);
  });
});

describe("pengeluaran routes & RBAC (FR-10)", () => {
  let ownerToken = "";
  let cashierToken = "";
  let cashierId = "";
  let store: MockPengeluaran[] = [];
  let spies: ReturnType<typeof spyOn>[] = [];

  const exp1Id = new Types.ObjectId();
  const exp2Id = new Types.ObjectId();

  beforeAll(async () => {
    const auth = await createAuth();

    await auth.api.createUser({
      body: {
        name: "Owner Exp",
        email: "owner.exp@warkus.com",
        password: "password123",
        role: "admin",
        data: { staffRole: "owner" },
      },
    });
    const cashierRes = await auth.api.createUser({
      body: {
        name: "Cashier Exp",
        email: "cashier.exp@warkus.com",
        password: "password123",
        role: "user",
        data: { staffRole: "cashier" },
      },
    });
    cashierId = cashierRes.user.id;

    const ownerLogin = await app.request("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "owner.exp@warkus.com",
        password: "password123",
      }),
    });
    ownerToken = ((await ownerLogin.json()) as { token: string }).token;

    const cashierLogin = await app.request("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "cashier.exp@warkus.com",
        password: "password123",
      }),
    });
    cashierToken = ((await cashierLogin.json()) as { token: string }).token;
  });

  beforeEach(() => {
    store = [
      {
        _id: exp1Id,
        id_user: cashierId,
        tanggal: new Date("2026-12-25T08:00:00.000Z"),
        kategori: "Gas LPG",
        nominal: 22000,
        keterangan: "Gas 3kg",
        createdAt: new Date("2026-12-25T08:00:00.000Z"),
        updatedAt: new Date("2026-12-25T08:00:00.000Z"),
      },
      {
        _id: exp2Id,
        id_user: cashierId,
        tanggal: new Date("2026-12-27T09:00:00.000Z"),
        kategori: "Bahan Baku",
        nominal: 50000,
        keterangan: "Beli kopi & gula",
        createdAt: new Date("2026-12-27T09:00:00.000Z"),
        updatedAt: new Date("2026-12-27T09:00:00.000Z"),
      },
    ];

    spies = [
      spyOn(PengeluaranModel, "find").mockImplementation(
        ((query: Record<string, unknown> = {}) => {
          const rows = store.filter((row) => {
            if (
              query.kategori instanceof RegExp &&
              !query.kategori.test(row.kategori)
            ) {
              return false;
            }
            const tglRange = query.tanggal as
              | { $gte?: Date; $lte?: Date }
              | undefined;
            if (tglRange?.$gte && row.tanggal < tglRange.$gte) return false;
            if (tglRange?.$lte && row.tanggal > tglRange.$lte) return false;
            if (Array.isArray(query.$or)) {
              const matched = query.$or.some((cond) => {
                const entry = Object.entries(cond as Record<string, RegExp>)[0];
                if (!entry) return false;
                const [field, rx] = entry;
                return rx.test(
                  String(row[field as keyof MockPengeluaran] ?? ""),
                );
              });
              if (!matched) return false;
            }
            return true;
          });
          const chain = {
            sort() {
              rows.sort((a, b) => b.tanggal.getTime() - a.tanggal.getTime());
              return chain;
            },
            async lean() {
              return rows.map((r) => ({ ...r }));
            },
          };
          return chain;
        }) as never,
      ),
      spyOn(PengeluaranModel, "findById").mockImplementation(
        ((id: string) => ({
          async lean() {
            const found = store.find((e) => String(e._id) === String(id));
            return found ? { ...found } : null;
          },
        })) as never,
      ),
      spyOn(PengeluaranModel, "create").mockImplementation(
        (async (
          data: Omit<MockPengeluaran, "_id" | "createdAt" | "updatedAt">,
        ) => {
          const now = new Date();
          const created: MockPengeluaran = {
            _id: new Types.ObjectId(),
            ...data,
            createdAt: now,
            updatedAt: now,
          };
          store.push(created);
          return created;
        }) as never,
      ),
      spyOn(PengeluaranModel, "findByIdAndUpdate").mockImplementation(
        ((id: string, update: { $set?: Partial<MockPengeluaran> }) => ({
          async lean() {
            const idx = store.findIndex((e) => String(e._id) === String(id));
            if (idx === -1) return null;
            store[idx] = {
              ...store[idx],
              ...update.$set,
              updatedAt: new Date(),
            };
            return { ...store[idx] };
          },
        })) as never,
      ),
      spyOn(PengeluaranModel, "findByIdAndDelete").mockImplementation(
        ((id: string) => ({
          async lean() {
            const idx = store.findIndex((e) => String(e._id) === String(id));
            if (idx === -1) return null;
            const [removed] = store.splice(idx, 1);
            return removed;
          },
        })) as never,
      ),
    ];
  });

  afterEach(() => {
    for (const spy of spies) spy.mockRestore();
    spies = [];
  });

  test("RBAC allows cashier to read/create expenses and restricts edit/delete to owner", async () => {
    expect((await app.request("/api/v1/pengeluaran")).status).toBe(401);

    const createByCashier = await app.request("/api/v1/pengeluaran", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cashierToken}`,
      },
      body: JSON.stringify({
        tanggal: "2026-12-27",
        kategori: "Es Batu",
        nominal: 15000,
        keterangan: "Es batu kristal",
      }),
    });
    expect(createByCashier.status).toBe(201);
    const createdJson = (await createByCashier.json()) as {
      data: { id: string; id_user: string; nominal: number };
    };
    expect(createdJson.data.id_user).toBe(cashierId);
    expect(createdJson.data.nominal).toBe(15000);

    const cashierPatch = await app.request(`/api/v1/pengeluaran/${exp1Id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cashierToken}`,
      },
      body: JSON.stringify({ nominal: 99000 }),
    });
    expect(cashierPatch.status).toBe(403);

    const cashierDel = await app.request(`/api/v1/pengeluaran/${exp1Id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    expect(cashierDel.status).toBe(403);
  });

  test("rejects nominal <= 0 and supports category, date range, and search filters", async () => {
    const zeroRes = await app.request("/api/v1/pengeluaran", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        tanggal: "2026-12-27",
        kategori: "Listrik",
        nominal: 0,
      }),
    });
    expect(zeroRes.status).toBe(400);

    const allRes = await app.request("/api/v1/pengeluaran", {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    expect(allRes.status).toBe(200);
    const allJson = (await allRes.json()) as {
      total_nominal: number;
      data: { id: string }[];
    };
    expect(allJson.total_nominal).toBe(72000);
    expect(allJson.data).toHaveLength(2);

    const dateRes = await app.request(
      "/api/v1/pengeluaran?mulai=2026-12-26&selesai=2026-12-27",
      { headers: { Authorization: `Bearer ${ownerToken}` } },
    );
    expect(dateRes.status).toBe(200);
    const dateJson = (await dateRes.json()) as {
      total_nominal: number;
      data: { id: string }[];
    };
    expect(dateJson.total_nominal).toBe(50000);
    expect(dateJson.data.map((e) => e.id)).toEqual([String(exp2Id)]);

    const katRes = await app.request("/api/v1/pengeluaran?kategori=gas%20lpg", {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(katRes.status).toBe(200);
    const katJson = (await katRes.json()) as { data: { id: string }[] };
    expect(katJson.data.map((e) => e.id)).toEqual([String(exp1Id)]);

    const qRes = await app.request("/api/v1/pengeluaran?q=kopi", {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(qRes.status).toBe(200);
    const qJson = (await qRes.json()) as { data: { id: string }[] };
    expect(qJson.data.map((e) => e.id)).toEqual([String(exp2Id)]);
  });

  test("owner can view detail, edit, and delete expenses with 400/404 validation", async () => {
    expect(
      (
        await app.request("/api/v1/pengeluaran/bukan-id", {
          headers: { Authorization: `Bearer ${ownerToken}` },
        })
      ).status,
    ).toBe(400);

    expect(
      (
        await app.request(`/api/v1/pengeluaran/${new Types.ObjectId()}`, {
          headers: { Authorization: `Bearer ${ownerToken}` },
        })
      ).status,
    ).toBe(404);

    const detailRes = await app.request(`/api/v1/pengeluaran/${exp1Id}`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(detailRes.status).toBe(200);

    const patchRes = await app.request(`/api/v1/pengeluaran/${exp1Id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ nominal: 24000, keterangan: "Harga naik" }),
    });
    expect(patchRes.status).toBe(200);
    const patchJson = (await patchRes.json()) as {
      data: { nominal: number; keterangan: string };
    };
    expect(patchJson.data.nominal).toBe(24000);
    expect(patchJson.data.keterangan).toBe("Harga naik");

    const delRes = await app.request(`/api/v1/pengeluaran/${exp1Id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(delRes.status).toBe(200);
    expect(store).toHaveLength(1);
  });
});
