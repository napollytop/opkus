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
import mongoose, { Types } from "mongoose";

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
const { default: transaksiRoutes } = await import(
  "../../src/routes/transaksi.routes"
);
const { createAuth } = await import("../../src/handlers/auth");
const { MejaModel } = await import("../../src/models/meja");
const { PembayaranModel } = await import("../../src/models/pembayaran");
const { TransaksiModel } = await import("../../src/models/transaksi");
const {
  DEFAULT_OVERDUE_THRESHOLD_MINUTES,
  getOverdueThresholdMinutes,
  getTransaksiTerlambat,
  parseStatusFilter,
  TransaksiError,
} = await import("../../src/services/transaksi.service");

type MockMeja = {
  _id: Types.ObjectId;
  nomor_meja: string;
  status_meja: "kosong" | "terisi";
  active_transaksi_id: Types.ObjectId | null;
};

type MockTransaksi = {
  _id: Types.ObjectId;
  id_meja: Types.ObjectId;
  id_user: string;
  items: {
    id_menu: Types.ObjectId;
    nama_menu_snapshot: string;
    harga_satuan_snapshot: Types.Decimal128;
    jumlah: number;
    subtotal: Types.Decimal128;
  }[];
  total_harga: Types.Decimal128;
  sisa_tagihan: Types.Decimal128;
  status_transaksi: string;
  nama_pelanggan_kasbon?: string;
  no_hp_kasbon?: string;
  waktu_transaksi: Date;
  createdAt: Date;
  updatedAt: Date;
};

type MockPembayaran = {
  _id: Types.ObjectId;
  id_transaksi: Types.ObjectId;
  id_user: string;
  jenis: "LANGSUNG" | "PELUNASAN_KASBON";
  metode: "TUNAI" | "QRIS";
  provider: "MANUAL";
  nominal: number;
  uang_diterima?: number;
  kembalian?: number;
  status: "PENDING" | "PAID" | "EXPIRED" | "FAILED" | "CANCELLED";
  paid_at?: Date;
  createdAt: Date;
};

const app = new Hono();
app.route("/api", authRoute);
app.route("/api/v1/", transaksiRoutes);

function dec(amount: number): Types.Decimal128 {
  return mongoose.Types.Decimal128.fromString(String(amount));
}

function makeChain<T>(resolveValue: (populated: boolean) => T) {
  let populated = false;
  const chain = {
    populate() {
      populated = true;
      return chain;
    },
    sort() {
      return chain;
    },
    async lean() {
      return resolveValue(populated);
    },
  };
  return chain;
}

describe("transaksi service pure helpers", () => {
  test("getOverdueThresholdMinutes defaults to 30 and validates env values", () => {
    expect(DEFAULT_OVERDUE_THRESHOLD_MINUTES).toBe(30);
    expect(getOverdueThresholdMinutes("")).toBe(30);
    expect(getOverdueThresholdMinutes("45")).toBe(45);
    expect(getOverdueThresholdMinutes("0")).toBe(30);
    expect(getOverdueThresholdMinutes("-10")).toBe(30);
    expect(getOverdueThresholdMinutes("abc")).toBe(30);
    expect(getOverdueThresholdMinutes("12.5")).toBe(30);
  });

  test("parseStatusFilter accepts valid status and rejects invalid status", () => {
    expect(parseStatusFilter(undefined)).toBeUndefined();
    expect(parseStatusFilter("  ")).toBeUndefined();
    expect(parseStatusFilter("Belum Bayar")).toBe("Belum Bayar");
    expect(parseStatusFilter("Kasbon")).toBe("Kasbon");
    expect(() => parseStatusFilter("Ngawur")).toThrow(TransaksiError);
  });
});

describe("transaksi management routes & business rules", () => {
  let ownerToken = "";
  let cashierToken = "";

  let mejaList: MockMeja[] = [];
  let transaksiList: MockTransaksi[] = [];
  let pembayaranList: MockPembayaran[] = [];
  let spies: ReturnType<typeof spyOn>[] = [];
  let originalThresholdEnv: string | undefined;

  const meja1Id = new Types.ObjectId();
  const meja2Id = new Types.ObjectId();
  const menuId = new Types.ObjectId();

  const trxBelumBayarBaruId = new Types.ObjectId();
  const trxBelumBayarTerlambatId = new Types.ObjectId();
  const trxKasbonId = new Types.ObjectId();
  const trxCicilanId = new Types.ObjectId();
  const trxSelesaiId = new Types.ObjectId();
  const trxPendingQrisId = new Types.ObjectId();
  const trxCancelledPaymentId = new Types.ObjectId();
  const trxOtherTableActiveId = new Types.ObjectId();

  function populateMeja(trx: MockTransaksi) {
    const meja = mejaList.find((m) => m._id.equals(trx.id_meja)) ?? null;
    return {
      ...trx,
      id_meja: meja ? { ...meja } : trx.id_meja,
    };
  }

  function installModelSpies() {
    const transaksiFindSpy = spyOn(TransaksiModel, "find").mockImplementation(
      ((query: Record<string, unknown> = {}) => {
        const result = transaksiList.filter((trx) => {
          if (
            query.status_transaksi &&
            trx.status_transaksi !== query.status_transaksi
          ) {
            return false;
          }
          const waktuQuery = query.waktu_transaksi as
            | { $lt?: Date }
            | undefined;
          if (waktuQuery?.$lt) {
            if (!(trx.waktu_transaksi.getTime() < waktuQuery.$lt.getTime())) {
              return false;
            }
          }
          return true;
        });

        let shouldPopulate = false;
        const chain = {
          populate() {
            shouldPopulate = true;
            return chain;
          },
          sort(sortSpec: Record<string, number>) {
            const dir = sortSpec.waktu_transaksi ?? 1;
            result.sort(
              (a, b) =>
                (a.waktu_transaksi.getTime() - b.waktu_transaksi.getTime()) *
                dir,
            );
            return chain;
          },
          async lean() {
            return shouldPopulate ? result.map(populateMeja) : result;
          },
        };
        return chain;
      }) as never,
    );

    const transaksiFindByIdSpy = spyOn(
      TransaksiModel,
      "findById",
    ).mockImplementation(((id: string | Types.ObjectId) =>
      makeChain((populated) => {
        const found = transaksiList.find((t) => String(t._id) === String(id));
        if (!found) return null;
        return populated ? populateMeja(found) : { ...found };
      })) as never);

    const transaksiFindOneAndUpdateSpy = spyOn(
      TransaksiModel,
      "findOneAndUpdate",
    ).mockImplementation(
      ((
        filter: Record<string, unknown>,
        update: { $set?: Partial<MockTransaksi> },
      ) =>
        makeChain((populated) => {
          const idx = transaksiList.findIndex(
            (t) =>
              String(t._id) === String(filter._id) &&
              t.status_transaksi === filter.status_transaksi,
          );
          if (idx === -1) return null;
          transaksiList[idx] = {
            ...transaksiList[idx],
            ...update.$set,
          };
          return populated
            ? populateMeja(transaksiList[idx])
            : { ...transaksiList[idx] };
        })) as never,
    );

    const transaksiUpdateOneSpy = spyOn(
      TransaksiModel,
      "updateOne",
    ).mockImplementation(
      (async (
        filter: Record<string, unknown>,
        update: { $set?: Partial<MockTransaksi> },
      ) => {
        const idx = transaksiList.findIndex(
          (t) =>
            String(t._id) === String(filter._id) &&
            t.status_transaksi === filter.status_transaksi,
        );
        if (idx === -1) return { modifiedCount: 0 };
        transaksiList[idx] = {
          ...transaksiList[idx],
          ...update.$set,
        };
        return { modifiedCount: 1 };
      }) as never,
    );

    const pembayaranFindSpy = spyOn(PembayaranModel, "find").mockImplementation(
      ((query: Record<string, unknown>) => {
        const rows = pembayaranList.filter(
          (p) => String(p.id_transaksi) === String(query.id_transaksi),
        );
        const chain = {
          sort() {
            rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
            return chain;
          },
          async lean() {
            return rows.map((r) => ({ ...r }));
          },
        };
        return chain;
      }) as never,
    );

    const pembayaranFindOneSpy = spyOn(
      PembayaranModel,
      "findOne",
    ).mockImplementation(((query: Record<string, unknown>) =>
      makeChain(() => {
        const statusFilter = query.status as { $in?: string[] } | undefined;
        const found = pembayaranList.find((p) => {
          if (String(p.id_transaksi) !== String(query.id_transaksi)) {
            return false;
          }
          if (statusFilter?.$in && !statusFilter.$in.includes(p.status)) {
            return false;
          }
          return true;
        });
        return found ? { ...found } : null;
      })) as never);

    const mejaUpdateOneSpy = spyOn(MejaModel, "updateOne").mockImplementation(
      (async (
        filter: Record<string, unknown>,
        update: { $set?: Partial<MockMeja> },
      ) => {
        const idx = mejaList.findIndex(
          (m) =>
            String(m._id) === String(filter._id) &&
            String(m.active_transaksi_id) ===
              String(filter.active_transaksi_id),
        );
        if (idx === -1) return { modifiedCount: 0 };
        mejaList[idx] = {
          ...mejaList[idx],
          ...update.$set,
        };
        return { modifiedCount: 1 };
      }) as never,
    );

    spies = [
      transaksiFindSpy,
      transaksiFindByIdSpy,
      transaksiFindOneAndUpdateSpy,
      transaksiUpdateOneSpy,
      pembayaranFindSpy,
      pembayaranFindOneSpy,
      mejaUpdateOneSpy,
    ];
  }

  beforeAll(async () => {
    const auth = await createAuth();

    await auth.api.createUser({
      body: {
        name: "Owner Test",
        email: "owner.trx@warkus.com",
        password: "password123",
        role: "admin",
        data: { staffRole: "owner" },
      },
    });

    await auth.api.createUser({
      body: {
        name: "Cashier Test",
        email: "cashier.trx@warkus.com",
        password: "password123",
        role: "user",
        data: { staffRole: "cashier" },
      },
    });

    const ownerLogin = await app.request("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "owner.trx@warkus.com",
        password: "password123",
      }),
    });
    ownerToken = ((await ownerLogin.json()) as { token: string }).token;

    const cashierLogin = await app.request("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "cashier.trx@warkus.com",
        password: "password123",
      }),
    });
    cashierToken = ((await cashierLogin.json()) as { token: string }).token;
  });

  beforeEach(() => {
    originalThresholdEnv = process.env.OVERDUE_THRESHOLD_MINUTES;
    delete process.env.OVERDUE_THRESHOLD_MINUTES;

    const now = Date.now();
    const min = 60_000;

    mejaList = [
      {
        _id: meja1Id,
        nomor_meja: "M01",
        status_meja: "terisi",
        active_transaksi_id: trxBelumBayarTerlambatId,
      },
      {
        _id: meja2Id,
        nomor_meja: "M02",
        status_meja: "terisi",
        active_transaksi_id: trxBelumBayarBaruId,
      },
    ];

    const baseItem = [
      {
        id_menu: menuId,
        nama_menu_snapshot: "Kopi Hitam",
        harga_satuan_snapshot: dec(10000),
        jumlah: 2,
        subtotal: dec(20000),
      },
    ];

    transaksiList = [
      {
        _id: trxBelumBayarBaruId,
        id_meja: meja2Id,
        id_user: "cashier-1",
        items: baseItem,
        total_harga: dec(20000),
        sisa_tagihan: dec(20000),
        status_transaksi: "Belum Bayar",
        waktu_transaksi: new Date(now - 10 * min),
        createdAt: new Date(now - 10 * min),
        updatedAt: new Date(now - 10 * min),
      },
      {
        _id: trxBelumBayarTerlambatId,
        id_meja: meja1Id,
        id_user: "cashier-1",
        items: baseItem,
        total_harga: dec(20000),
        sisa_tagihan: dec(20000),
        status_transaksi: "Belum Bayar",
        waktu_transaksi: new Date(now - 45 * min),
        createdAt: new Date(now - 45 * min),
        updatedAt: new Date(now - 45 * min),
      },
      {
        _id: trxKasbonId,
        id_meja: meja1Id,
        id_user: "cashier-1",
        items: baseItem,
        total_harga: dec(20000),
        sisa_tagihan: dec(20000),
        status_transaksi: "Kasbon",
        nama_pelanggan_kasbon: "Budi",
        no_hp_kasbon: "081234567890",
        waktu_transaksi: new Date(now - 120 * min),
        createdAt: new Date(now - 120 * min),
        updatedAt: new Date(now - 120 * min),
      },
      {
        _id: trxCicilanId,
        id_meja: meja1Id,
        id_user: "cashier-1",
        items: baseItem,
        total_harga: dec(20000),
        sisa_tagihan: dec(10000),
        status_transaksi: "Cicilan",
        nama_pelanggan_kasbon: "Sari",
        no_hp_kasbon: "081200001111",
        waktu_transaksi: new Date(now - 90 * min),
        createdAt: new Date(now - 90 * min),
        updatedAt: new Date(now - 90 * min),
      },
      {
        _id: trxSelesaiId,
        id_meja: meja1Id,
        id_user: "cashier-1",
        items: baseItem,
        total_harga: dec(20000),
        sisa_tagihan: dec(0),
        status_transaksi: "Selesai",
        waktu_transaksi: new Date(now - 180 * min),
        createdAt: new Date(now - 180 * min),
        updatedAt: new Date(now - 180 * min),
      },
      {
        _id: trxPendingQrisId,
        id_meja: meja1Id,
        id_user: "cashier-1",
        items: baseItem,
        total_harga: dec(20000),
        sisa_tagihan: dec(20000),
        status_transaksi: "Belum Bayar",
        waktu_transaksi: new Date(now - 15 * min),
        createdAt: new Date(now - 15 * min),
        updatedAt: new Date(now - 15 * min),
      },
      {
        _id: trxCancelledPaymentId,
        id_meja: meja1Id,
        id_user: "cashier-1",
        items: baseItem,
        total_harga: dec(20000),
        sisa_tagihan: dec(20000),
        status_transaksi: "Belum Bayar",
        waktu_transaksi: new Date(now - 5 * min),
        createdAt: new Date(now - 5 * min),
        updatedAt: new Date(now - 5 * min),
      },
      {
        _id: trxOtherTableActiveId,
        id_meja: meja2Id,
        id_user: "cashier-1",
        items: baseItem,
        total_harga: dec(20000),
        sisa_tagihan: dec(20000),
        status_transaksi: "Belum Bayar",
        waktu_transaksi: new Date(now - 20 * min),
        createdAt: new Date(now - 20 * min),
        updatedAt: new Date(now - 20 * min),
      },
    ];

    pembayaranList = [
      {
        _id: new Types.ObjectId(),
        id_transaksi: trxCicilanId,
        id_user: "cashier-1",
        jenis: "PELUNASAN_KASBON",
        metode: "TUNAI",
        provider: "MANUAL",
        nominal: 10000,
        uang_diterima: 20000,
        kembalian: 10000,
        status: "PAID",
        paid_at: new Date(now - 60 * min),
        createdAt: new Date(now - 60 * min),
      },
      {
        _id: new Types.ObjectId(),
        id_transaksi: trxPendingQrisId,
        id_user: "cashier-1",
        jenis: "LANGSUNG",
        metode: "QRIS",
        provider: "MANUAL",
        nominal: 20000,
        status: "PENDING",
        createdAt: new Date(now - 10 * min),
      },
      {
        _id: new Types.ObjectId(),
        id_transaksi: trxCancelledPaymentId,
        id_user: "cashier-1",
        jenis: "LANGSUNG",
        metode: "QRIS",
        provider: "MANUAL",
        nominal: 20000,
        status: "CANCELLED",
        createdAt: new Date(now - 4 * min),
      },
    ];

    installModelSpies();
  });

  afterEach(() => {
    for (const spy of spies) {
      spy.mockRestore();
    }
    spies = [];
    if (originalThresholdEnv === undefined) {
      delete process.env.OVERDUE_THRESHOLD_MINUTES;
    } else {
      process.env.OVERDUE_THRESHOLD_MINUTES = originalThresholdEnv;
    }
  });

  test("GET /api/v1/transaksi lists summaries and filters by status_transaksi", async () => {
    const unauth = await app.request("/api/v1/transaksi");
    expect(unauth.status).toBe(401);

    const allRes = await app.request("/api/v1/transaksi", {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    expect(allRes.status).toBe(200);
    const allJson = (await allRes.json()) as {
      data: { id: string; jumlah_item: number; total_harga: number }[];
    };
    expect(allJson.data).toHaveLength(transaksiList.length);
    expect(allJson.data[0].jumlah_item).toBe(2);
    expect(allJson.data[0].total_harga).toBe(20000);

    const kasbonRes = await app.request(
      "/api/v1/transaksi?status_transaksi=Kasbon",
      {
        headers: { Authorization: `Bearer ${ownerToken}` },
      },
    );
    expect(kasbonRes.status).toBe(200);
    const kasbonJson = (await kasbonRes.json()) as {
      data: { id: string; status_transaksi: string; nama_pelanggan_kasbon?: string }[];
    };
    expect(kasbonJson.data).toHaveLength(1);
    expect(kasbonJson.data[0].id).toBe(String(trxKasbonId));
    expect(kasbonJson.data[0].nama_pelanggan_kasbon).toBe("Budi");

    const badFilterRes = await app.request(
      "/api/v1/transaksi?status_transaksi=Invalid",
      {
        headers: { Authorization: `Bearer ${cashierToken}` },
      },
    );
    expect(badFilterRes.status).toBe(400);
  });

  test("GET /api/v1/transaksi/:id returns full detail and handles 400/404", async () => {
    const invalidRes = await app.request("/api/v1/transaksi/bukan-objectid", {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    expect(invalidRes.status).toBe(400);

    const missingRes = await app.request(
      `/api/v1/transaksi/${new Types.ObjectId()}`,
      {
        headers: { Authorization: `Bearer ${cashierToken}` },
      },
    );
    expect(missingRes.status).toBe(404);

    const detailRes = await app.request(`/api/v1/transaksi/${trxCicilanId}`, {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    expect(detailRes.status).toBe(200);
    const json = (await detailRes.json()) as {
      data: {
        id: string;
        meja: { nomor_meja: string };
        items: { nama_menu_snapshot: string; subtotal: number }[];
        total_harga: number;
        sisa_tagihan: number;
        status_transaksi: string;
        riwayat_pembayaran: { nominal: number; status: string }[];
      };
    };
    expect(json.data.id).toBe(String(trxCicilanId));
    expect(json.data.meja.nomor_meja).toBe("M01");
    expect(json.data.items).toHaveLength(1);
    expect(json.data.items[0].subtotal).toBe(20000);
    expect(json.data.total_harga).toBe(20000);
    expect(json.data.sisa_tagihan).toBe(10000);
    expect(json.data.status_transaksi).toBe("Cicilan");
    expect(json.data.riwayat_pembayaran).toHaveLength(1);
    expect(json.data.riwayat_pembayaran[0].status).toBe("PAID");
    expect(json.data.riwayat_pembayaran[0].nominal).toBe(10000);
  });

  test("PATCH /api/v1/transaksi/:id/batal is owner-only and frees table only if still active", async () => {
    const cashierRes = await app.request(
      `/api/v1/transaksi/${trxBelumBayarTerlambatId}/batal`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${cashierToken}` },
      },
    );
    expect(cashierRes.status).toBe(403);

    // Owner cancels active transaction on meja1 -> meja1 becomes kosong
    const ownerRes = await app.request(
      `/api/v1/transaksi/${trxBelumBayarTerlambatId}/batal`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${ownerToken}` },
      },
    );
    expect(ownerRes.status).toBe(200);
    const ownerJson = (await ownerRes.json()) as {
      data: {
        transaksi: { status_transaksi: string };
        meja_dikosongkan: boolean;
      };
    };
    expect(ownerJson.data.transaksi.status_transaksi).toBe("Dibatalkan");
    expect(ownerJson.data.meja_dikosongkan).toBe(true);
    expect(mejaList[0].status_meja).toBe("kosong");
    expect(mejaList[0].active_transaksi_id).toBeNull();

    // Repeat cancel -> 409
    const repeatRes = await app.request(
      `/api/v1/transaksi/${trxBelumBayarTerlambatId}/batal`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${ownerToken}` },
      },
    );
    expect(repeatRes.status).toBe(409);

    // Cancel transaction referencing meja2, while meja2.active_transaksi_id points to trxBelumBayarBaruId
    const otherRes = await app.request(
      `/api/v1/transaksi/${trxOtherTableActiveId}/batal`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${ownerToken}` },
      },
    );
    expect(otherRes.status).toBe(200);
    const otherJson = (await otherRes.json()) as {
      data: { meja_dikosongkan: boolean };
    };
    expect(otherJson.data.meja_dikosongkan).toBe(false);
    expect(mejaList[1].status_meja).toBe("terisi");
    expect(String(mejaList[1].active_transaksi_id)).toBe(
      String(trxBelumBayarBaruId),
    );
  });

  test("PATCH /api/v1/transaksi/:id/batal rejects PAID or PENDING payments without deleting records", async () => {
    const initialPaymentCount = pembayaranList.length;

    const paidRes = await app.request(`/api/v1/transaksi/${trxCicilanId}/batal`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(paidRes.status).toBe(409);
    expect(
      transaksiList.find((t) => t._id.equals(trxCicilanId))?.status_transaksi,
    ).toBe("Cicilan");

    const pendingRes = await app.request(
      `/api/v1/transaksi/${trxPendingQrisId}/batal`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${ownerToken}` },
      },
    );
    expect(pendingRes.status).toBe(409);
    expect(
      transaksiList.find((t) => t._id.equals(trxPendingQrisId))?.status_transaksi,
    ).toBe("Belum Bayar");

    const selesaiRes = await app.request(
      `/api/v1/transaksi/${trxSelesaiId}/batal`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${ownerToken}` },
      },
    );
    expect(selesaiRes.status).toBe(409);

    // CANCELLED payment does not block cancellation
    const cancelledPayRes = await app.request(
      `/api/v1/transaksi/${trxCancelledPaymentId}/batal`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${ownerToken}` },
      },
    );
    expect(cancelledPayRes.status).toBe(200);
    expect(pembayaranList).toHaveLength(initialPaymentCount);
  });

  test("PATCH /api/v1/transaksi/:id/batal reverts if a concurrent payment appears", async () => {
    let checks = 0;
    const raceSpy = spyOn(PembayaranModel, "findOne").mockImplementation(
      ((query: Record<string, unknown>) =>
        makeChain(() => {
          checks += 1;
          if (checks === 1) return null;
          return {
            _id: new Types.ObjectId(),
            id_transaksi: query.id_transaksi,
            status: "PAID",
          };
        })) as never,
    );
    spies.push(raceSpy);

    const res = await app.request(
      `/api/v1/transaksi/${trxBelumBayarTerlambatId}/batal`,
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${ownerToken}` },
      },
    );
    expect(res.status).toBe(409);
    expect(
      transaksiList.find((t) => t._id.equals(trxBelumBayarTerlambatId))
        ?.status_transaksi,
    ).toBe("Belum Bayar");
    expect(mejaList[0].status_meja).toBe("terisi");
  });

  test("GET /api/v1/transaksi/terlambat is matched before /:id and respects threshold", async () => {
    const res = await app.request("/api/v1/transaksi/terlambat", {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      threshold_menit: number;
      data: {
        id: string;
        status_transaksi: string;
        durasi_terlambat_menit: number;
      }[];
    };
    expect(json.threshold_menit).toBe(30);
    expect(json.data).toHaveLength(1);
    expect(json.data[0].id).toBe(String(trxBelumBayarTerlambatId));
    expect(json.data[0].status_transaksi).toBe("Belum Bayar");
    expect(json.data[0].durasi_terlambat_menit).toBeGreaterThanOrEqual(45);

    // Lower threshold via env includes 20-min and 15-min Belum Bayar transactions, excludes non-Belum Bayar
    process.env.OVERDUE_THRESHOLD_MINUTES = "12";
    const envRes = await app.request("/api/v1/transaksi/terlambat", {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    expect(envRes.status).toBe(200);
    const envJson = (await envRes.json()) as {
      threshold_menit: number;
      data: { id: string }[];
    };
    expect(envJson.threshold_menit).toBe(12);
    expect(envJson.data.map((t) => t.id)).toEqual([
      String(trxBelumBayarTerlambatId),
      String(trxOtherTableActiveId),
      String(trxPendingQrisId),
    ]);

    // Strict boundary check: exact 30 minutes is not yet past 30-minute threshold
    const exactNow = new Date(
      transaksiList
        .find((t) => t._id.equals(trxBelumBayarTerlambatId))!
        .waktu_transaksi.getTime() +
        30 * 60_000,
    );
    const boundaryResult = await getTransaksiTerlambat({
      now: exactNow,
      thresholdMinutes: 30,
    });
    expect(boundaryResult.data).toHaveLength(0);
  });
});
