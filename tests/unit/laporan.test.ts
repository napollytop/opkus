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
const { default: laporanRoutes } = await import(
  "../../src/routes/laporan.routes"
);
const { createAuth } = await import("../../src/handlers/auth");
const { BarangStokModel } = await import("../../src/models/barang_stok");
const { PembayaranModel } = await import("../../src/models/pembayaran");
const { PengeluaranModel } = await import("../../src/models/pengeluaran");
const { TransaksiModel } = await import("../../src/models/transaksi");
const {
  calculateLabaBersih,
  formatLaporanCsv,
  generateLaporanKeuangan,
  LaporanError,
  resolveDateRange,
} = await import("../../src/services/laporan.service");

const app = new Hono();
app.route("/api", authRoute);
app.route("/api/v1/", laporanRoutes);

function dec(value: number) {
  return mongoose.Types.Decimal128.fromString(String(value));
}

describe("laporan pure helpers", () => {
  const fixedNow = new Date("2026-12-27T10:00:00.000Z");

  test("resolves harian, mingguan, bulanan, and custom ranges", () => {
    const harian = resolveDateRange({ periode: "harian" }, fixedNow);
    expect(harian.mulai.toISOString()).toBe("2026-12-27T00:00:00.000Z");
    expect(harian.selesai.toISOString()).toBe("2026-12-27T23:59:59.999Z");

    const mingguan = resolveDateRange({ periode: "mingguan" }, fixedNow);
    expect(mingguan.mulai.toISOString()).toBe("2026-12-21T00:00:00.000Z");
    expect(mingguan.selesai.toISOString()).toBe("2026-12-27T23:59:59.999Z");

    const bulanan = resolveDateRange({ periode: "bulanan" }, fixedNow);
    expect(bulanan.mulai.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(bulanan.selesai.toISOString()).toBe("2026-12-27T23:59:59.999Z");

    const custom = resolveDateRange(
      { mulai: "2026-12-01", selesai: "2026-12-10" },
      fixedNow,
    );
    expect(custom.tipe).toBe("custom");
    expect(custom.mulai.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(custom.selesai.toISOString()).toBe("2026-12-10T23:59:59.999Z");

    expect(() => resolveDateRange({ periode: "tahunan" }, fixedNow)).toThrow(
      LaporanError,
    );
    expect(() =>
      resolveDateRange({ periode: "custom", mulai: "2026-12-01" }, fixedNow),
    ).toThrow(LaporanError);
    expect(() =>
      resolveDateRange({ mulai: "2026-12-10", selesai: "2026-12-01" }, fixedNow),
    ).toThrow(LaporanError);
  });

  test("calculates laba bersih and neutralizes CSV formula injection", () => {
    expect(calculateLabaBersih(100_000, 35_000)).toBe(65_000);
    expect(calculateLabaBersih(20_000, 50_000)).toBe(-30_000);

    const csv = formatLaporanCsv({
      periode: {
        tipe: "harian",
        mulai: new Date("2026-12-27T00:00:00.000Z"),
        selesai: new Date("2026-12-27T23:59:59.999Z"),
      },
      pemasukan: {
        total_pemasukan: 100000,
        jumlah_pembayaran: 2,
        pemasukan_langsung: 60000,
        pemasukan_pelunasan_kasbon: 40000,
        pemasukan_tunai: 70000,
        pemasukan_qris: 30000,
      },
      piutang_kasbon: {
        total_piutang: 25000,
        jumlah_transaksi: 1,
        daftar: [],
      },
      pengeluaran: {
        total_pengeluaran: 30000,
        jumlah_pengeluaran: 1,
        per_kategori: [{ kategori: "=CMD()", total: 30000 }],
      },
      laba_bersih: 70000,
      stok: {
        total_item: 1,
        jumlah_stok_minimum: 1,
        item_stok_minimum: [
          {
            id: "1",
            nama_barang: 'Gula "Aren"',
            satuan: "kg",
            jumlah_stok: 2,
            stok_minimum: 5,
          },
        ],
      },
    });

    expect(csv).toContain('"\'=CMD()"');
    expect(csv).toContain('"Gula ""Aren"" (kg)"');
    expect(csv).toContain('"laba_bersih","laba_bersih",70000');
  });
});

describe("laporan routes & RBAC (FR-11, FR-12 CSV)", () => {
  let ownerToken = "";
  let cashierToken = "";
  let spies: ReturnType<typeof spyOn>[] = [];

  const payments = [
    {
      _id: new Types.ObjectId(),
      jenis: "LANGSUNG",
      metode: "TUNAI",
      nominal: 50000,
      status: "PAID",
      paid_at: new Date("2026-12-27T02:00:00.000Z"),
    },
    {
      _id: new Types.ObjectId(),
      jenis: "LANGSUNG",
      metode: "QRIS",
      nominal: 30000,
      status: "PAID",
      paid_at: new Date("2026-12-27T04:00:00.000Z"),
    },
    {
      _id: new Types.ObjectId(),
      jenis: "PELUNASAN_KASBON",
      metode: "TUNAI",
      nominal: 20000,
      status: "PAID",
      paid_at: new Date("2026-12-27T06:00:00.000Z"),
    },
    {
      _id: new Types.ObjectId(),
      jenis: "LANGSUNG",
      metode: "QRIS",
      nominal: 99000,
      status: "PENDING",
      paid_at: new Date("2026-12-27T07:00:00.000Z"),
    },
    {
      _id: new Types.ObjectId(),
      jenis: "LANGSUNG",
      metode: "TUNAI",
      nominal: 40000,
      status: "PAID",
      paid_at: new Date("2026-12-20T05:00:00.000Z"),
    },
  ];

  const piutang = [
    {
      _id: new Types.ObjectId(),
      status_transaksi: "Kasbon",
      sisa_tagihan: dec(25000),
      nama_pelanggan_kasbon: "Budi",
      no_hp_kasbon: "08123456789",
      waktu_transaksi: new Date("2026-12-26T05:00:00.000Z"),
    },
    {
      _id: new Types.ObjectId(),
      status_transaksi: "Cicilan",
      sisa_tagihan: dec(15000),
      nama_pelanggan_kasbon: "Sari",
      no_hp_kasbon: "08129998887",
      waktu_transaksi: new Date("2026-12-25T05:00:00.000Z"),
    },
    {
      _id: new Types.ObjectId(),
      status_transaksi: "Selesai",
      sisa_tagihan: dec(0),
      waktu_transaksi: new Date("2026-12-24T05:00:00.000Z"),
    },
  ];

  const expenses = [
    {
      _id: new Types.ObjectId(),
      tanggal: new Date("2026-12-27T03:00:00.000Z"),
      kategori: "Bahan Baku",
      nominal: 30000,
    },
    {
      _id: new Types.ObjectId(),
      tanggal: new Date("2026-12-27T05:00:00.000Z"),
      kategori: "Gas LPG",
      nominal: 22000,
    },
    {
      _id: new Types.ObjectId(),
      tanggal: new Date("2026-12-10T05:00:00.000Z"),
      kategori: "Listrik",
      nominal: 100000,
    },
  ];

  const stocks = [
    {
      _id: new Types.ObjectId(),
      nama_barang: "Biji Kopi",
      satuan: "kg",
      jumlah_stok: 10,
      stok_minimum: 5,
    },
    {
      _id: new Types.ObjectId(),
      nama_barang: "Gula Pasir",
      satuan: "kg",
      jumlah_stok: 3,
      stok_minimum: 5,
    },
  ];

  beforeAll(async () => {
    const auth = await createAuth();
    await auth.api.createUser({
      body: {
        name: "Owner Report",
        email: "owner.rep@warkus.com",
        password: "password123",
        role: "admin",
        data: { staffRole: "owner" },
      },
    });
    await auth.api.createUser({
      body: {
        name: "Cashier Report",
        email: "cashier.rep@warkus.com",
        password: "password123",
        role: "user",
        data: { staffRole: "cashier" },
      },
    });

    const ownerLogin = await app.request("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "owner.rep@warkus.com",
        password: "password123",
      }),
    });
    ownerToken = ((await ownerLogin.json()) as { token: string }).token;

    const cashierLogin = await app.request("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "cashier.rep@warkus.com",
        password: "password123",
      }),
    });
    cashierToken = ((await cashierLogin.json()) as { token: string }).token;
  });

  beforeEach(() => {
    spies = [
      spyOn(PembayaranModel, "find").mockImplementation(
        ((query: Record<string, unknown>) => ({
          async lean() {
            const range = query.paid_at as { $gte: Date; $lte: Date };
            return payments.filter(
              (p) =>
                p.status === query.status &&
                p.paid_at >= range.$gte &&
                p.paid_at <= range.$lte,
            );
          },
        })) as never,
      ),
      spyOn(TransaksiModel, "find").mockImplementation(
        ((query: Record<string, unknown>) => {
          const statusCond = query.status_transaksi as { $in: string[] };
          const rows = piutang.filter((t) =>
            statusCond.$in.includes(t.status_transaksi),
          );
          const chain = {
            sort() {
              return chain;
            },
            async lean() {
              return rows;
            },
          };
          return chain;
        }) as never,
      ),
      spyOn(PengeluaranModel, "find").mockImplementation(
        ((query: Record<string, unknown>) => ({
          async lean() {
            const range = query.tanggal as { $gte: Date; $lte: Date };
            return expenses.filter(
              (e) => e.tanggal >= range.$gte && e.tanggal <= range.$lte,
            );
          },
        })) as never,
      ),
      spyOn(BarangStokModel, "find").mockImplementation(
        (() => {
          const chain = {
            sort() {
              return chain;
            },
            async lean() {
              return stocks;
            },
          };
          return chain;
        }) as never,
      ),
    ];
  });

  afterEach(() => {
    for (const spy of spies) spy.mockRestore();
    spies = [];
  });

  test("restricts laporan and export endpoints to owner", async () => {
    expect((await app.request("/api/v1/laporan")).status).toBe(401);
    expect(
      (
        await app.request("/api/v1/laporan", {
          headers: { Authorization: `Bearer ${cashierToken}` },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await app.request("/api/v1/laporan/export?format=csv", {
          headers: { Authorization: `Bearer ${cashierToken}` },
        })
      ).status,
    ).toBe(403);
  });

  test("aggregates pemasukan, piutang separately, pengeluaran, laba bersih, and stok summary", async () => {
    const res = await app.request(
      "/api/v1/laporan?mulai=2026-12-27&selesai=2026-12-27",
      { headers: { Authorization: `Bearer ${ownerToken}` } },
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      data: {
        pemasukan: {
          total_pemasukan: number;
          jumlah_pembayaran: number;
          pemasukan_langsung: number;
          pemasukan_pelunasan_kasbon: number;
          pemasukan_tunai: number;
          pemasukan_qris: number;
        };
        piutang_kasbon: {
          total_piutang: number;
          jumlah_transaksi: number;
        };
        pengeluaran: {
          total_pengeluaran: number;
          jumlah_pengeluaran: number;
          per_kategori: { kategori: string; total: number }[];
        };
        laba_bersih: number;
        stok: {
          total_item: number;
          jumlah_stok_minimum: number;
        };
      };
    };

    // Only PAID payments on 2026-12-27: 50k + 30k + 20k = 100k (PENDING 99k and 2026-12-20 40k excluded)
    expect(json.data.pemasukan.total_pemasukan).toBe(100_000);
    expect(json.data.pemasukan.jumlah_pembayaran).toBe(3);
    expect(json.data.pemasukan.pemasukan_langsung).toBe(80_000);
    expect(json.data.pemasukan.pemasukan_pelunasan_kasbon).toBe(20_000);
    expect(json.data.pemasukan.pemasukan_tunai).toBe(70_000);
    expect(json.data.pemasukan.pemasukan_qris).toBe(30_000);

    // Unpaid kasbon/cicilan kept separate from cash net profit: 25k + 15k = 40k
    expect(json.data.piutang_kasbon.total_piutang).toBe(40_000);
    expect(json.data.piutang_kasbon.jumlah_transaksi).toBe(2);

    // Expenses on 2026-12-27: 30k + 22k = 52k (2026-12-10 100k excluded)
    expect(json.data.pengeluaran.total_pengeluaran).toBe(52_000);
    expect(json.data.pengeluaran.jumlah_pengeluaran).toBe(2);
    expect(json.data.pengeluaran.per_kategori[0]).toEqual({
      kategori: "Bahan Baku",
      total: 30_000,
    });

    // Net profit = 100k - 52k = 48k (does NOT include unpaid 40k kasbon)
    expect(json.data.laba_bersih).toBe(48_000);

    expect(json.data.stok.total_item).toBe(2);
    expect(json.data.stok.jumlah_stok_minimum).toBe(1);
  });

  test("exports laporan as CSV and rejects unsupported formats", async () => {
    const pdfRes = await app.request(
      "/api/v1/laporan/export?format=pdf&mulai=2026-12-27&selesai=2026-12-27",
      { headers: { Authorization: `Bearer ${ownerToken}` } },
    );
    expect(pdfRes.status).toBe(400);

    const csvRes = await app.request(
      "/api/v1/laporan/export?format=csv&mulai=2026-12-27&selesai=2026-12-27",
      { headers: { Authorization: `Bearer ${ownerToken}` } },
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("content-type")).toContain("text/csv");
    expect(csvRes.headers.get("content-disposition")).toContain(
      "laporan-opkus-2026-12-27-2026-12-27.csv",
    );
    const body = await csvRes.text();
    expect(body).toContain('"pemasukan","total_pemasukan",100000');
    expect(body).toContain('"laba_bersih","laba_bersih",48000');
    expect(body).toContain('"piutang_kasbon","total_piutang",40000');

    // Direct helper check for monthly range with fixed now
    const direct = await generateLaporanKeuangan(
      { periode: "bulanan" },
      { now: new Date("2026-12-27T12:00:00.000Z") },
    );
    expect(direct.pemasukan.total_pemasukan).toBe(140_000);
    expect(direct.pengeluaran.total_pengeluaran).toBe(152_000);
    expect(direct.laba_bersih).toBe(-12_000);
  });
});
