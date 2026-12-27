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
const { default: stokRoutes } = await import("../../src/routes/stok.routes");
const { createAuth } = await import("../../src/handlers/auth");
const { BarangStokModel } = await import("../../src/models/barang_stok");
const { MutasiStokModel } = await import("../../src/models/mutasi_stok");
const { SupplierModel } = await import("../../src/models/supplier");
const {
  isStokMinimum,
  StokError,
  validateBarangStokCreate,
  validateBarangStokUpdate,
  validateMutasiInput,
} = await import("../../src/services/stok.service");

type MockSupplier = {
  _id: Types.ObjectId;
  nama_supplier: string;
  kategori_barang: string;
  no_kontak: string;
  kecamatan: string;
};

type MockBarang = {
  _id: Types.ObjectId;
  id_supplier: Types.ObjectId;
  nama_barang: string;
  satuan: string;
  jumlah_stok: number;
  stok_minimum: number;
  createdAt: Date;
  updatedAt: Date;
};

type MockMutasi = {
  _id: Types.ObjectId;
  id_barang: Types.ObjectId;
  id_user: string;
  jenis: "MASUK" | "KELUAR";
  qty: number;
  stok_sebelum: number;
  stok_sesudah: number;
  keterangan?: string;
  createdAt: Date;
};

const app = new Hono();
app.route("/api", authRoute);
app.route("/api/v1/", stokRoutes);

describe("stok validation helpers", () => {
  test("isStokMinimum triggers when jumlah_stok <= stok_minimum", () => {
    expect(isStokMinimum(5, 10)).toBe(true);
    expect(isStokMinimum(10, 10)).toBe(true);
    expect(isStokMinimum(11, 10)).toBe(false);
  });

  test("validates create, update (blocks direct jumlah_stok), and mutasi inputs", () => {
    const supId = new Types.ObjectId().toString();
    const created = validateBarangStokCreate({
      id_supplier: supId,
      nama_barang: "Biji Kopi",
      satuan: "kg",
      jumlah_stok: 10,
      stok_minimum: 3,
    });
    expect(created.nama_barang).toBe("Biji Kopi");
    expect(created.jumlah_stok).toBe(10);

    expect(() =>
      validateBarangStokCreate({
        id_supplier: "bad-id",
        nama_barang: "Gula",
        satuan: "kg",
      }),
    ).toThrow(StokError);

    expect(() => validateBarangStokUpdate({ jumlah_stok: 50 })).toThrow(
      StokError,
    );
    expect(() => validateBarangStokUpdate({})).toThrow(StokError);

    expect(validateMutasiInput({ jenis: "MASUK", qty: 5, keterangan: " Restok " }))
      .toEqual({ jenis: "MASUK", qty: 5, keterangan: "Restok" });
    expect(() => validateMutasiInput({ jenis: "MASUK", qty: 0 })).toThrow(
      StokError,
    );
    expect(() => validateMutasiInput({ jenis: "KELUAR", qty: 1.5 })).toThrow(
      StokError,
    );
    expect(() => validateMutasiInput({ jenis: "RUSAK", qty: 2 })).toThrow(
      StokError,
    );
  });
});

describe("stok & mutasi routes (FR-06, FR-07)", () => {
  let ownerToken = "";
  let cashierToken = "";

  let supplierStore: MockSupplier[] = [];
  let barangStore: MockBarang[] = [];
  let mutasiStore: MockMutasi[] = [];
  let spies: ReturnType<typeof spyOn>[] = [];

  const supId = new Types.ObjectId();
  const kopiId = new Types.ObjectId();
  const gulaId = new Types.ObjectId();
  const susuId = new Types.ObjectId();

  function populateSupplierPublic(row: MockBarang) {
    const sup = supplierStore.find((s) => s._id.equals(row.id_supplier));
    return {
      ...row,
      id_supplier: sup
        ? {
            _id: sup._id,
            nama_supplier: sup.nama_supplier,
            kategori_barang: sup.kategori_barang,
            kecamatan: sup.kecamatan,
          }
        : row.id_supplier,
    };
  }

  beforeAll(async () => {
    const auth = await createAuth();

    await auth.api.createUser({
      body: {
        name: "Owner Stok",
        email: "owner.stok@warkus.com",
        password: "password123",
        role: "admin",
        data: { staffRole: "owner" },
      },
    });
    await auth.api.createUser({
      body: {
        name: "Cashier Stok",
        email: "cashier.stok@warkus.com",
        password: "password123",
        role: "user",
        data: { staffRole: "cashier" },
      },
    });

    const ownerLogin = await app.request("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "owner.stok@warkus.com",
        password: "password123",
      }),
    });
    ownerToken = ((await ownerLogin.json()) as { token: string }).token;

    const cashierLogin = await app.request("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "cashier.stok@warkus.com",
        password: "password123",
      }),
    });
    cashierToken = ((await cashierLogin.json()) as { token: string }).token;
  });

  beforeEach(() => {
    const now = new Date();
    supplierStore = [
      {
        _id: supId,
        nama_supplier: "Agen Kopi Kuningan",
        kategori_barang: "Kopi",
        no_kontak: "081299990000",
        kecamatan: "Kuningan",
      },
    ];

    barangStore = [
      {
        _id: kopiId,
        id_supplier: supId,
        nama_barang: "Biji Kopi Robusta",
        satuan: "kg",
        jumlah_stok: 10,
        stok_minimum: 5,
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: gulaId,
        id_supplier: supId,
        nama_barang: "Gula Pasir",
        satuan: "kg",
        jumlah_stok: 5,
        stok_minimum: 5,
        createdAt: now,
        updatedAt: now,
      },
      {
        _id: susuId,
        id_supplier: supId,
        nama_barang: "Susu Kental Manis",
        satuan: "kaleng",
        jumlah_stok: 2,
        stok_minimum: 6,
        createdAt: now,
        updatedAt: now,
      },
    ];

    mutasiStore = [
      {
        _id: new Types.ObjectId(),
        id_barang: kopiId,
        id_user: "owner-1",
        jenis: "MASUK",
        qty: 10,
        stok_sebelum: 0,
        stok_sesudah: 10,
        keterangan: "Stok awal",
        createdAt: now,
      },
    ];

    spies = [
      spyOn(SupplierModel, "findById").mockImplementation(
        ((id: string | Types.ObjectId) => ({
          async lean() {
            const found = supplierStore.find(
              (s) => String(s._id) === String(id),
            );
            return found ? { ...found } : null;
          },
        })) as never,
      ),
      spyOn(BarangStokModel, "find").mockImplementation(
        ((query: Record<string, unknown> = {}) => {
          const rows = barangStore.filter((row) => {
            if (
              query.id_supplier &&
              String(row.id_supplier) !== String(query.id_supplier)
            ) {
              return false;
            }
            if (
              query.nama_barang instanceof RegExp &&
              !query.nama_barang.test(row.nama_barang)
            ) {
              return false;
            }
            if (query.$expr && !(row.jumlah_stok <= row.stok_minimum)) {
              return false;
            }
            return true;
          });
          let shouldPopulate = false;
          const chain = {
            populate() {
              shouldPopulate = true;
              return chain;
            },
            sort() {
              rows.sort((a, b) => a.nama_barang.localeCompare(b.nama_barang));
              return chain;
            },
            async lean() {
              return shouldPopulate
                ? rows.map(populateSupplierPublic)
                : rows.map((r) => ({ ...r }));
            },
          };
          return chain;
        }) as never,
      ),
      spyOn(BarangStokModel, "findById").mockImplementation(
        ((id: string | Types.ObjectId) => {
          let shouldPopulate = false;
          const chain = {
            populate() {
              shouldPopulate = true;
              return chain;
            },
            async lean() {
              const found = barangStore.find(
                (b) => String(b._id) === String(id),
              );
              if (!found) return null;
              return shouldPopulate
                ? populateSupplierPublic(found)
                : { ...found };
            },
          };
          return chain;
        }) as never,
      ),
      spyOn(BarangStokModel, "create").mockImplementation(
        (async (data: Omit<MockBarang, "_id" | "createdAt" | "updatedAt">) => {
          const now = new Date();
          const created: MockBarang = {
            _id: new Types.ObjectId(),
            ...data,
            createdAt: now,
            updatedAt: now,
          };
          barangStore.push(created);
          return created;
        }) as never,
      ),
      spyOn(BarangStokModel, "findByIdAndUpdate").mockImplementation(
        ((id: string, update: { $set?: Partial<MockBarang> }) => {
          let shouldPopulate = false;
          const chain = {
            populate() {
              shouldPopulate = true;
              return chain;
            },
            async lean() {
              const idx = barangStore.findIndex(
                (b) => String(b._id) === String(id),
              );
              if (idx === -1) return null;
              barangStore[idx] = {
                ...barangStore[idx],
                ...update.$set,
                updatedAt: new Date(),
              };
              return shouldPopulate
                ? populateSupplierPublic(barangStore[idx])
                : { ...barangStore[idx] };
            },
          };
          return chain;
        }) as never,
      ),
      spyOn(BarangStokModel, "findOneAndUpdate").mockImplementation(
        ((
          filter: Record<string, unknown>,
          update: { $inc?: { jumlah_stok?: number } },
        ) => {
          let shouldPopulate = false;
          const chain = {
            populate() {
              shouldPopulate = true;
              return chain;
            },
            async lean() {
              const idx = barangStore.findIndex((b) => {
                if (String(b._id) !== String(filter._id)) return false;
                const stockCond = filter.jumlah_stok as
                  | { $gte?: number }
                  | undefined;
                if (
                  stockCond?.$gte !== undefined &&
                  !(b.jumlah_stok >= stockCond.$gte)
                ) {
                  return false;
                }
                return true;
              });
              if (idx === -1) return null;
              const delta = update.$inc?.jumlah_stok ?? 0;
              barangStore[idx] = {
                ...barangStore[idx],
                jumlah_stok: barangStore[idx].jumlah_stok + delta,
                updatedAt: new Date(),
              };
              return shouldPopulate
                ? populateSupplierPublic(barangStore[idx])
                : { ...barangStore[idx] };
            },
          };
          return chain;
        }) as never,
      ),
      spyOn(BarangStokModel, "updateOne").mockImplementation(
        (async (
          filter: Record<string, unknown>,
          update: { $inc?: { jumlah_stok?: number } },
        ) => {
          const idx = barangStore.findIndex(
            (b) => String(b._id) === String(filter._id),
          );
          if (idx === -1) return { modifiedCount: 0 };
          barangStore[idx] = {
            ...barangStore[idx],
            jumlah_stok:
              barangStore[idx].jumlah_stok + (update.$inc?.jumlah_stok ?? 0),
          };
          return { modifiedCount: 1 };
        }) as never,
      ),
      spyOn(BarangStokModel, "findByIdAndDelete").mockImplementation(
        ((id: string) => ({
          async lean() {
            const idx = barangStore.findIndex(
              (b) => String(b._id) === String(id),
            );
            if (idx === -1) return null;
            const [removed] = barangStore.splice(idx, 1);
            return removed;
          },
        })) as never,
      ),
      spyOn(MutasiStokModel, "find").mockImplementation(
        ((query: Record<string, unknown>) => {
          const rows = mutasiStore.filter((m) => {
            if (String(m.id_barang) !== String(query.id_barang)) return false;
            if (query.jenis && m.jenis !== query.jenis) return false;
            return true;
          });
          const chain = {
            sort() {
              rows.sort(
                (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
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
      spyOn(MutasiStokModel, "findOne").mockImplementation(
        ((query: Record<string, unknown>) => ({
          async lean() {
            const found = mutasiStore.find(
              (m) => String(m.id_barang) === String(query.id_barang),
            );
            return found ? { ...found } : null;
          },
        })) as never,
      ),
      spyOn(MutasiStokModel, "create").mockImplementation(
        (async (data: Omit<MockMutasi, "_id" | "createdAt">) => {
          const created: MockMutasi = {
            _id: new Types.ObjectId(),
            ...data,
            createdAt: new Date(),
          };
          mutasiStore.push(created);
          return created;
        }) as never,
      ),
    ];
  });

  afterEach(() => {
    for (const spy of spies) spy.mockRestore();
    spies = [];
  });

  test("RBAC allows cashier to view/mutate stock while blocking master CRUD", async () => {
    expect((await app.request("/api/v1/stok")).status).toBe(401);

    expect(
      (
        await app.request("/api/v1/stok", {
          headers: { Authorization: `Bearer ${cashierToken}` },
        })
      ).status,
    ).toBe(200);

    expect(
      (
        await app.request("/api/v1/stok", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${cashierToken}`,
          },
          body: JSON.stringify({}),
        })
      ).status,
    ).toBe(403);

    expect(
      (
        await app.request(`/api/v1/stok/${kopiId}`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${cashierToken}`,
          },
          body: JSON.stringify({ stok_minimum: 2 }),
        })
      ).status,
    ).toBe(403);

    expect(
      (
        await app.request(`/api/v1/stok/${gulaId}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${cashierToken}` },
        })
      ).status,
    ).toBe(403);
  });

  test("GET /api/v1/stok/minimum matches before /:id and hides supplier contact", async () => {
    const res = await app.request("/api/v1/stok/minimum", {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      total: number;
      data: {
        id: string;
        is_stok_minimum: boolean;
        supplier: Record<string, unknown>;
      }[];
    };
    expect(json.total).toBe(2);
    expect(json.data.map((d) => d.id)).toEqual([
      String(gulaId),
      String(susuId),
    ]);
    expect(json.data[0].is_stok_minimum).toBe(true);
    expect(json.data[0].supplier.no_kontak).toBeUndefined();
  });

  test("owner CRUD validates supplier, blocks direct jumlah_stok edit, and protects mutation history", async () => {
    const missingSup = await app.request("/api/v1/stok", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        id_supplier: new Types.ObjectId().toString(),
        nama_barang: "Teh Tubruk",
        satuan: "pack",
      }),
    });
    expect(missingSup.status).toBe(404);

    const createRes = await app.request("/api/v1/stok", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({
        id_supplier: supId.toString(),
        nama_barang: "Teh Tubruk",
        satuan: "pack",
        jumlah_stok: 12,
        stok_minimum: 4,
      }),
    });
    expect(createRes.status).toBe(201);
    const createdId = ((await createRes.json()) as { data: { id: string } })
      .data.id;

    const directQtyPatch = await app.request(`/api/v1/stok/${createdId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ jumlah_stok: 99 }),
    });
    expect(directQtyPatch.status).toBe(400);

    const patchRes = await app.request(`/api/v1/stok/${createdId}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ stok_minimum: 6 }),
    });
    expect(patchRes.status).toBe(200);

    // Item with existing mutation cannot be deleted
    const protectedDel = await app.request(`/api/v1/stok/${kopiId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(protectedDel.status).toBe(409);

    // Item without mutation can be deleted
    const okDel = await app.request(`/api/v1/stok/${createdId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(okDel.status).toBe(200);
  });

  test("POST /api/v1/stok/:id/mutasi records MASUK/KELUAR, triggers alert, and prevents negative stock", async () => {
    // Stock-out exceeding available stock -> 409, no mutation written
    const beforeMutasiCount = mutasiStore.length;
    const tooMuchRes = await app.request(`/api/v1/stok/${kopiId}/mutasi`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cashierToken}`,
      },
      body: JSON.stringify({ jenis: "KELUAR", qty: 11 }),
    });
    expect(tooMuchRes.status).toBe(409);
    expect(barangStore.find((b) => b._id.equals(kopiId))?.jumlah_stok).toBe(10);
    expect(mutasiStore).toHaveLength(beforeMutasiCount);

    // Valid stock-out hitting minimum threshold triggers alert_stok_minimum
    const outRes = await app.request(`/api/v1/stok/${kopiId}/mutasi`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cashierToken}`,
      },
      body: JSON.stringify({
        jenis: "KELUAR",
        qty: 5,
        keterangan: "Pemakaian pagi",
      }),
    });
    expect(outRes.status).toBe(201);
    const outJson = (await outRes.json()) as {
      data: {
        barang: { jumlah_stok: number; is_stok_minimum: boolean };
        mutasi: { stok_sebelum: number; stok_sesudah: number; jenis: string };
        alert_stok_minimum: boolean;
      };
    };
    expect(outJson.data.barang.jumlah_stok).toBe(5);
    expect(outJson.data.mutasi.stok_sebelum).toBe(10);
    expect(outJson.data.mutasi.stok_sesudah).toBe(5);
    expect(outJson.data.alert_stok_minimum).toBe(true);

    // Restock clears minimum alert
    const inRes = await app.request(`/api/v1/stok/${kopiId}/mutasi`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cashierToken}`,
      },
      body: JSON.stringify({ jenis: "MASUK", qty: 8 }),
    });
    expect(inRes.status).toBe(201);
    const inJson = (await inRes.json()) as {
      data: {
        barang: { jumlah_stok: number };
        alert_stok_minimum: boolean;
      };
    };
    expect(inJson.data.barang.jumlah_stok).toBe(13);
    expect(inJson.data.alert_stok_minimum).toBe(false);

    // Filter mutation history
    const keluarHistory = await app.request(
      `/api/v1/stok/${kopiId}/mutasi?jenis=KELUAR`,
      { headers: { Authorization: `Bearer ${cashierToken}` } },
    );
    expect(keluarHistory.status).toBe(200);
    const keluarJson = (await keluarHistory.json()) as {
      data: { jenis: string; qty: number }[];
    };
    expect(keluarJson.data).toHaveLength(1);
    expect(keluarJson.data[0].qty).toBe(5);

    const badJenis = await app.request(
      `/api/v1/stok/${kopiId}/mutasi?jenis=HILANG`,
      { headers: { Authorization: `Bearer ${cashierToken}` } },
    );
    expect(badJenis.status).toBe(400);
  });

  test("rolls back stock quantity if saving MutasiStok fails", async () => {
    const failSpy = spyOn(MutasiStokModel, "create").mockImplementation(
      (async () => {
        throw new Error("db write failed");
      }) as never,
    );
    spies.push(failSpy);

    const appWithErr = new Hono();
    appWithErr.route("/api/v1/", stokRoutes);
    appWithErr.onError((_err, c) => c.json({ message: "server error" }, 500));

    const res = await appWithErr.request(`/api/v1/stok/${kopiId}/mutasi`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cashierToken}`,
      },
      body: JSON.stringify({ jenis: "KELUAR", qty: 4 }),
    });
    expect(res.status).toBe(500);
    expect(barangStore.find((b) => b._id.equals(kopiId))?.jumlah_stok).toBe(10);
  });
});
