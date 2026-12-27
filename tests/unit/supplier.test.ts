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
const { default: supplierRoutes } = await import(
  "../../src/routes/supplier.routes"
);
const { createAuth } = await import("../../src/handlers/auth");
const { SupplierModel } = await import("../../src/models/supplier");
const {
  buildSupplierQuery,
  SupplierError,
  validateSupplierCreate,
  validateSupplierUpdate,
} = await import("../../src/services/supplier.service");

type MockSupplier = {
  _id: Types.ObjectId;
  nama_supplier: string;
  kategori_barang: string;
  no_kontak: string;
  alamat: string;
  kecamatan: string;
  latitude: number;
  longitude: number;
  createdAt: Date;
  updatedAt: Date;
};

const app = new Hono();
app.route("/api", authRoute);
app.route("/api/v1/", supplierRoutes);

describe("supplier validation helpers", () => {
  test("validates coordinates and required fields", () => {
    const valid = validateSupplierCreate({
      nama_supplier: " Toko Kopi Jaya ",
      kategori_barang: "Kopi",
      no_kontak: "081234567890",
      alamat: "Jl. Siliwangi No. 10",
      kecamatan: "Kuningan",
      latitude: -6.976,
      longitude: 108.483,
    });
    expect(valid.nama_supplier).toBe("Toko Kopi Jaya");

    expect(() =>
      validateSupplierCreate({
        nama_supplier: "X",
        kategori_barang: "Kopi",
        no_kontak: "0812",
        alamat: "Alamat",
        kecamatan: "Kuningan",
        latitude: -91,
        longitude: 108.483,
      }),
    ).toThrow(SupplierError);

    expect(() =>
      validateSupplierCreate({
        nama_supplier: "X",
        kategori_barang: "Kopi",
        no_kontak: "0812",
        alamat: "Alamat",
        kecamatan: "Kuningan",
        latitude: -6.976,
        longitude: 181,
      }),
    ).toThrow(SupplierError);

    expect(() => validateSupplierUpdate({})).toThrow(SupplierError);
  });

  test("escapes regex characters in supplier search query", () => {
    const query = buildSupplierQuery({
      kecamatan: "Kuningan",
      q: "Gula (Aren)+",
    });
    const orList = query.$or as { nama_supplier?: RegExp }[];
    expect(orList[0].nama_supplier?.test("Gula (Aren)+")).toBe(true);
    expect(orList[0].nama_supplier?.test("Gula Aren")).toBe(false);
  });
});

describe("supplier routes & RBAC (FR-08, FR-09)", () => {
  let ownerToken = "";
  let cashierToken = "";
  let store: MockSupplier[] = [];
  let spies: ReturnType<typeof spyOn>[] = [];

  const sup1Id = new Types.ObjectId();
  const sup2Id = new Types.ObjectId();

  beforeAll(async () => {
    const auth = await createAuth();
    await auth.api.createUser({
      body: {
        name: "Owner Supplier",
        email: "owner.sup@warkus.com",
        password: "password123",
        role: "admin",
        data: { staffRole: "owner" },
      },
    });
    await auth.api.createUser({
      body: {
        name: "Cashier Supplier",
        email: "cashier.sup@warkus.com",
        password: "password123",
        role: "user",
        data: { staffRole: "cashier" },
      },
    });

    const ownerLogin = await app.request("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "owner.sup@warkus.com",
        password: "password123",
      }),
    });
    ownerToken = ((await ownerLogin.json()) as { token: string }).token;

    const cashierLogin = await app.request("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "cashier.sup@warkus.com",
        password: "password123",
      }),
    });
    cashierToken = ((await cashierLogin.json()) as { token: string }).token;
  });

  beforeEach(() => {
    const now = new Date();
    store = [
      {
        _id: sup1Id,
        nama_supplier: "Agen Kopi Kuningan",
        kategori_barang: "Kopi",
        no_kontak: "081211112222",
        alamat: "Jl. Nanjung Mulya",
        kecamatan: "Kuningan",
        latitude: -6.9756,
        longitude: 108.4831,
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: sup2Id,
        nama_supplier: "Pasar Gula Cigugur",
        kategori_barang: "Gula",
        no_kontak: "081333334444",
        alamat: "Jl. Raya Cigugur",
        kecamatan: "Cigugur",
        latitude: -6.9682,
        longitude: 108.4589,
        createdAt: now,
        updatedAt: now,
      },
    ];

    spies = [
      spyOn(SupplierModel, "find").mockImplementation(
        ((query: Record<string, unknown> = {}) => {
          const rows = store.filter((row) => {
            if (
              query.kecamatan instanceof RegExp &&
              !query.kecamatan.test(row.kecamatan)
            ) {
              return false;
            }
            if (
              query.kategori_barang instanceof RegExp &&
              !query.kategori_barang.test(row.kategori_barang)
            ) {
              return false;
            }
            if (Array.isArray(query.$or)) {
              const matched = query.$or.some((cond) => {
                const entry = Object.entries(cond as Record<string, RegExp>)[0];
                if (!entry) return false;
                const [field, rx] = entry;
                return rx.test(String(row[field as keyof MockSupplier] ?? ""));
              });
              if (!matched) return false;
            }
            return true;
          });
          const chain = {
            sort() {
              rows.sort((a, b) =>
                a.nama_supplier.localeCompare(b.nama_supplier),
              );
              return chain;
            },
            async lean() {
              return rows.map((r) => ({ ...r }));
            },
          };
          return chain;
        }) as never,
      ),
      spyOn(SupplierModel, "findById").mockImplementation(
        ((id: string) => ({
          async lean() {
            const found = store.find((s) => String(s._id) === String(id));
            return found ? { ...found } : null;
          },
        })) as never,
      ),
      spyOn(SupplierModel, "create").mockImplementation(
        (async (data: Omit<MockSupplier, "_id" | "createdAt" | "updatedAt">) => {
          const now = new Date();
          const created: MockSupplier = {
            _id: new Types.ObjectId(),
            ...data,
            createdAt: now,
            updatedAt: now,
          };
          store.push(created);
          return created;
        }) as never,
      ),
      spyOn(SupplierModel, "findByIdAndUpdate").mockImplementation(
        ((id: string, update: { $set?: Partial<MockSupplier> }) => ({
          async lean() {
            const idx = store.findIndex((s) => String(s._id) === String(id));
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
      spyOn(SupplierModel, "findByIdAndDelete").mockImplementation(
        ((id: string) => ({
          async lean() {
            const idx = store.findIndex((s) => String(s._id) === String(id));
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

  test("restricts supplier endpoints to owner (UU PDP & RBAC)", async () => {
    expect((await app.request("/api/v1/suppliers")).status).toBe(401);

    expect(
      (
        await app.request("/api/v1/suppliers", {
          headers: { Authorization: `Bearer ${cashierToken}` },
        })
      ).status,
    ).toBe(403);

    expect(
      (
        await app.request("/api/v1/suppliers", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${cashierToken}`,
          },
          body: JSON.stringify({}),
        })
      ).status,
    ).toBe(403);
  });

  test("lists and filters suppliers by kecamatan, kategori_barang, and search q", async () => {
    const allRes = await app.request("/api/v1/suppliers", {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(allRes.status).toBe(200);
    const allJson = (await allRes.json()) as {
      data: { id: string; koordinat: { latitude: number; longitude: number } }[];
    };
    expect(allJson.data).toHaveLength(2);
    expect(allJson.data[0].koordinat).toEqual({
      latitude: -6.9756,
      longitude: 108.4831,
    });

    const kecRes = await app.request(
      "/api/v1/suppliers?kecamatan=cigugur",
      { headers: { Authorization: `Bearer ${ownerToken}` } },
    );
    expect(kecRes.status).toBe(200);
    const kecJson = (await kecRes.json()) as { data: { id: string }[] };
    expect(kecJson.data.map((s) => s.id)).toEqual([String(sup2Id)]);

    const katRes = await app.request(
      "/api/v1/suppliers?kategori_barang=kopi",
      { headers: { Authorization: `Bearer ${ownerToken}` } },
    );
    expect(katRes.status).toBe(200);
    const katJson = (await katRes.json()) as { data: { id: string }[] };
    expect(katJson.data.map((s) => s.id)).toEqual([String(sup1Id)]);

    const qRes = await app.request("/api/v1/suppliers?q=nanjung", {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(qRes.status).toBe(200);
    const qJson = (await qRes.json()) as { data: { id: string }[] };
    expect(qJson.data.map((s) => s.id)).toEqual([String(sup1Id)]);
  });

  test("supports supplier create, detail, update, delete with 400/404 validation", async () => {
    const badCreate = await app.request("/api/v1/suppliers", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ nama_supplier: "Kurang Field" }),
    });
    expect(badCreate.status).toBe(400);

    const createRes = await app.request("/api/v1/suppliers", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        nama_supplier: "Depot Gas Cilimus",
        kategori_barang: "Gas LPG",
        no_kontak: "081900001111",
        alamat: "Jl. Raya Cilimus",
        kecamatan: "Cilimus",
        latitude: -6.885,
        longitude: 108.485,
      }),
    });
    expect(createRes.status).toBe(201);
    const createdJson = (await createRes.json()) as {
      data: { id: string; nama_supplier: string };
    };
    const createdId = createdJson.data.id;
    expect(createdJson.data.nama_supplier).toBe("Depot Gas Cilimus");

    const invalidIdRes = await app.request("/api/v1/suppliers/bukan-id", {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(invalidIdRes.status).toBe(400);

    const detailRes = await app.request(`/api/v1/suppliers/${createdId}`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(detailRes.status).toBe(200);

    const updateRes = await app.request(`/api/v1/suppliers/${createdId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ no_kontak: "081999998888" }),
    });
    expect(updateRes.status).toBe(200);
    const updatedJson = (await updateRes.json()) as {
      data: { no_kontak: string };
    };
    expect(updatedJson.data.no_kontak).toBe("081999998888");

    const delRes = await app.request(`/api/v1/suppliers/${createdId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(delRes.status).toBe(200);

    const missingAfterDel = await app.request(
      `/api/v1/suppliers/${createdId}`,
      { headers: { Authorization: `Bearer ${ownerToken}` } },
    );
    expect(missingAfterDel.status).toBe(404);
  });
});
