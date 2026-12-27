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
const { default: webhookRoutes } = await import(
  "../../src/routes/webhook.routes"
);
const { createAuth } = await import("../../src/handlers/auth");
const { MejaModel } = await import("../../src/models/meja");
const { PembayaranModel } = await import("../../src/models/pembayaran");
const { TransaksiModel } = await import("../../src/models/transaksi");
const {
  buildBasicAuthHeader,
  computeMidtransSignature,
  createQrisCharge,
  getMidtransConfig,
  mapMidtransStatus,
  MidtransError,
  verifySignature,
} = await import("../../src/services/midtrans.service");

type MockMeja = {
  _id: Types.ObjectId;
  nomor_meja: string;
  status_meja: "kosong" | "terisi";
  active_transaksi_id: Types.ObjectId | null;
};

type MockTransaksi = {
  _id: Types.ObjectId;
  id_meja: Types.ObjectId;
  total_harga: Types.Decimal128;
  sisa_tagihan: Types.Decimal128;
  status_transaksi: string;
};

type MockPembayaran = {
  _id: Types.ObjectId;
  id_transaksi: Types.ObjectId;
  id_user: string;
  jenis: "LANGSUNG" | "PELUNASAN_KASBON";
  metode: "TUNAI" | "QRIS";
  provider: "MANUAL" | "MIDTRANS";
  nominal: number;
  status: "PENDING" | "PAID" | "EXPIRED" | "FAILED" | "CANCELLED";
  external_order_id?: string;
  gateway_transaction_id?: string;
  qris_payload?: string;
  expired_at?: Date;
  paid_at?: Date;
  is_sandbox?: boolean;
  perlu_rekonsiliasi?: boolean;
  raw_webhook?: Record<string, unknown>;
  createdAt: Date;
};

const TEST_SERVER_KEY = "SB-Mid-server-test-secret-key";

const app = new Hono();
app.route("/api", authRoute);
app.route("/api", webhookRoutes);
app.route("/api/v1/", transaksiRoutes);

function dec(value: number) {
  return mongoose.Types.Decimal128.fromString(String(value));
}

describe("midtrans service helpers", () => {
  const originalKey = process.env.MIDTRANS_SERVER_KEY;
  const originalSigKey = process.env.MIDTRANS_SIGNATURE_KEY;
  const originalProd = process.env.MIDTRANS_IS_PRODUCTION;

  afterEach(() => {
    if (originalKey === undefined) delete process.env.MIDTRANS_SERVER_KEY;
    else process.env.MIDTRANS_SERVER_KEY = originalKey;
    if (originalSigKey === undefined) delete process.env.MIDTRANS_SIGNATURE_KEY;
    else process.env.MIDTRANS_SIGNATURE_KEY = originalSigKey;
    if (originalProd === undefined) delete process.env.MIDTRANS_IS_PRODUCTION;
    else process.env.MIDTRANS_IS_PRODUCTION = originalProd;
  });

  test("getMidtransConfig validates server key and selects sandbox vs production URL", () => {
    delete process.env.MIDTRANS_SERVER_KEY;
    delete process.env.MIDTRANS_SIGNATURE_KEY;
    expect(() => getMidtransConfig()).toThrow(MidtransError);

    process.env.MIDTRANS_SERVER_KEY = TEST_SERVER_KEY;
    process.env.MIDTRANS_IS_PRODUCTION = "false";
    expect(getMidtransConfig().baseUrl).toBe("https://api.sandbox.midtrans.com");
    expect(getMidtransConfig().isProduction).toBe(false);
    expect(getMidtransConfig().signatureKey).toBe(TEST_SERVER_KEY);

    process.env.MIDTRANS_SIGNATURE_KEY = "sig-secret-custom";
    expect(getMidtransConfig().signatureKey).toBe("sig-secret-custom");

    process.env.MIDTRANS_IS_PRODUCTION = "true";
    expect(getMidtransConfig().baseUrl).toBe("https://api.midtrans.com");
    expect(getMidtransConfig().isProduction).toBe(true);
  });

  test("verifySignature checks SHA512 hash safely", () => {
    const sig = computeMidtransSignature(
      "OPKUS-123",
      "200",
      "25000.00",
      TEST_SERVER_KEY,
    );
    expect(
      verifySignature("OPKUS-123", "200", "25000.00", sig, TEST_SERVER_KEY),
    ).toBe(true);
    expect(
      verifySignature("OPKUS-123", "200", "25000", sig, TEST_SERVER_KEY),
    ).toBe(false);
    expect(
      verifySignature("OPKUS-123", "200", "25000.00", "wrong", TEST_SERVER_KEY),
    ).toBe(false);
  });

  test("mapMidtransStatus maps all Core API statuses correctly", () => {
    expect(mapMidtransStatus("pending")).toBe("PENDING");
    expect(mapMidtransStatus("settlement")).toBe("PAID");
    expect(mapMidtransStatus("capture")).toBe("PAID");
    expect(mapMidtransStatus("capture", "challenge")).toBe("PENDING");
    expect(mapMidtransStatus("expire")).toBe("EXPIRED");
    expect(mapMidtransStatus("cancel")).toBe("CANCELLED");
    expect(mapMidtransStatus("deny")).toBe("FAILED");
    expect(mapMidtransStatus("failure")).toBe("FAILED");
  });

  test("createQrisCharge uses Basic auth and extracts qr_string or action URL", async () => {
    process.env.MIDTRANS_SERVER_KEY = TEST_SERVER_KEY;
    process.env.MIDTRANS_IS_PRODUCTION = "false";

    let capturedAuth = "";
    const mockFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      capturedAuth = (init?.headers as Record<string, string>)?.Authorization;
      return new Response(
        JSON.stringify({
          status_code: "201",
          order_id: "OPKUS-ORDER-1",
          transaction_id: "gw-123",
          transaction_status: "pending",
          gross_amount: "20000.00",
          qr_string: "000201010212...",
          expiry_time: "2026-12-27 12:00:00",
        }),
        { status: 201 },
      );
    }) as typeof fetch;

    const result = await createQrisCharge("OPKUS-ORDER-1", 20000, {
      fetchImpl: mockFetch,
    });
    expect(capturedAuth).toBe(buildBasicAuthHeader(TEST_SERVER_KEY));
    expect(result.qris_payload).toBe("000201010212...");
    expect(result.is_sandbox).toBe(true);
    expect(result.expired_at?.toISOString()).toBe("2026-12-27T05:00:00.000Z");

    const fallbackFetch = (async () =>
      new Response(
        JSON.stringify({
          status_code: "201",
          order_id: "OPKUS-ORDER-2",
          transaction_status: "pending",
          gross_amount: "15000.00",
          actions: [
            { name: "generate-qr-code", url: "https://sandbox.example/qr.png" },
          ],
        }),
        { status: 201 },
      )) as unknown as typeof fetch;

    const fallbackRes = await createQrisCharge("OPKUS-ORDER-2", 15000, {
      fetchImpl: fallbackFetch,
    });
    expect(fallbackRes.qris_payload).toBe("https://sandbox.example/qr.png");

    const errorFetch = (async () =>
      new Response(
        JSON.stringify({
          status_code: "401",
          status_message: "Unknown Merchant server_key",
        }),
        { status: 401 },
      )) as unknown as typeof fetch;

    await expect(
      createQrisCharge("OPKUS-ORDER-3", 15000, { fetchImpl: errorFetch }),
    ).rejects.toThrow(MidtransError);
  });
});

describe("midtrans QRIS routes, webhook idempotency, late payment & sync", () => {
  let cashierToken = "";
  let mejaStore: MockMeja[] = [];
  let transaksiStore: MockTransaksi[] = [];
  let pembayaranStore: MockPembayaran[] = [];
  let spies: ReturnType<typeof spyOn>[] = [];
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.MIDTRANS_SERVER_KEY;
  const originalProd = process.env.MIDTRANS_IS_PRODUCTION;

  const mejaId = new Types.ObjectId();
  const trxId = new Types.ObjectId();
  const manualPayId = new Types.ObjectId();

  beforeAll(async () => {
    const auth = await createAuth();
    await auth.api.createUser({
      body: {
        name: "Cashier Midtrans",
        email: "cashier.mid@warkus.com",
        password: "password123",
        role: "user",
        data: { staffRole: "cashier" },
      },
    });
    const loginRes = await app.request("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "cashier.mid@warkus.com",
        password: "password123",
      }),
    });
    cashierToken = ((await loginRes.json()) as { token: string }).token;
  });

  beforeEach(() => {
    process.env.MIDTRANS_SERVER_KEY = TEST_SERVER_KEY;
    process.env.MIDTRANS_IS_PRODUCTION = "false";

    mejaStore = [
      {
        _id: mejaId,
        nomor_meja: "M01",
        status_meja: "terisi",
        active_transaksi_id: trxId,
      },
    ];
    transaksiStore = [
      {
        _id: trxId,
        id_meja: mejaId,
        total_harga: dec(20000),
        sisa_tagihan: dec(20000),
        status_transaksi: "Belum Bayar",
      },
    ];
    pembayaranStore = [
      {
        _id: manualPayId,
        id_transaksi: trxId,
        id_user: "cashier-1",
        jenis: "LANGSUNG",
        metode: "TUNAI",
        provider: "MANUAL",
        nominal: 5000,
        status: "CANCELLED",
        createdAt: new Date(),
      },
    ];

    spies = [
      spyOn(TransaksiModel, "findById").mockImplementation(
        (async (id: string | Types.ObjectId) => {
          const found = transaksiStore.find((t) => String(t._id) === String(id));
          return found ? { ...found } : null;
        }) as never,
      ),
      spyOn(TransaksiModel, "findOneAndUpdate").mockImplementation(
        (async (
          filter: Record<string, unknown>,
          update: { $set?: Partial<MockTransaksi> },
        ) => {
          const idx = transaksiStore.findIndex(
            (t) =>
              String(t._id) === String(filter._id) &&
              t.status_transaksi === filter.status_transaksi &&
              String(t.sisa_tagihan) === String(filter.sisa_tagihan),
          );
          if (idx === -1) return null;
          transaksiStore[idx] = { ...transaksiStore[idx], ...update.$set };
          return { ...transaksiStore[idx] };
        }) as never,
      ),
      spyOn(PembayaranModel, "findOne").mockImplementation(
        ((query: Record<string, unknown>) => {
          const matches = () => {
            const rows = pembayaranStore.filter((p) => {
              if (
                query.id_transaksi &&
                String(p.id_transaksi) !== String(query.id_transaksi)
              ) {
                return false;
              }
              if (query.metode && p.metode !== query.metode) return false;
              if (query.provider && p.provider !== query.provider) return false;
              if (query.status && p.status !== query.status) return false;
              if (
                query.external_order_id &&
                p.external_order_id !== query.external_order_id
              ) {
                return false;
              }
              return true;
            });
            return rows[0] ? { ...rows[0] } : null;
          };
          const result = {
            sort() {
              return result;
            },
            then(
              resolve: (v: MockPembayaran | null) => unknown,
              reject?: (e: unknown) => unknown,
            ) {
              return Promise.resolve(matches()).then(resolve, reject);
            },
          };
          return result;
        }) as never,
      ),
      spyOn(PembayaranModel, "findById").mockImplementation(
        (async (id: string | Types.ObjectId) => {
          const found = pembayaranStore.find((p) => String(p._id) === String(id));
          return found ? { ...found } : null;
        }) as never,
      ),
      spyOn(PembayaranModel, "create").mockImplementation(
        (async (data: Omit<MockPembayaran, "_id" | "createdAt">) => {
          const created: MockPembayaran = {
            _id: new Types.ObjectId(),
            ...data,
            createdAt: new Date(),
          };
          pembayaranStore.push(created);
          return { ...created };
        }) as never,
      ),
      spyOn(PembayaranModel, "updateOne").mockImplementation(
        (async (
          filter: Record<string, unknown>,
          update: { $set?: Partial<MockPembayaran> },
        ) => {
          const idx = pembayaranStore.findIndex(
            (p) =>
              String(p._id) === String(filter._id) &&
              (!filter.status || p.status === filter.status),
          );
          if (idx === -1) return { modifiedCount: 0 };
          pembayaranStore[idx] = { ...pembayaranStore[idx], ...update.$set };
          return { modifiedCount: 1 };
        }) as never,
      ),
      spyOn(PembayaranModel, "findOneAndUpdate").mockImplementation(
        (async (
          filter: Record<string, unknown>,
          update: { $set?: Partial<MockPembayaran> },
        ) => {
          const idx = pembayaranStore.findIndex((p) => {
            if (String(p._id) !== String(filter._id)) return false;
            const statusFilter = filter.status as
              | string
              | { $ne?: string }
              | undefined;
            if (typeof statusFilter === "string" && p.status !== statusFilter) {
              return false;
            }
            if (
              typeof statusFilter === "object" &&
              statusFilter?.$ne &&
              p.status === statusFilter.$ne
            ) {
              return false;
            }
            return true;
          });
          if (idx === -1) return null;
          pembayaranStore[idx] = { ...pembayaranStore[idx], ...update.$set };
          return { ...pembayaranStore[idx] };
        }) as never,
      ),
      spyOn(PembayaranModel, "findByIdAndUpdate").mockImplementation(
        (async (
          id: string | Types.ObjectId,
          update: { $set?: Partial<MockPembayaran> },
        ) => {
          const idx = pembayaranStore.findIndex((p) => String(p._id) === String(id));
          if (idx === -1) return null;
          pembayaranStore[idx] = { ...pembayaranStore[idx], ...update.$set };
          return { ...pembayaranStore[idx] };
        }) as never,
      ),
      spyOn(MejaModel, "updateOne").mockImplementation(
        (async (
          filter: Record<string, unknown>,
          update: { $set?: Partial<MockMeja> },
        ) => {
          const idx = mejaStore.findIndex(
            (m) =>
              String(m._id) === String(filter._id) &&
              String(m.active_transaksi_id) ===
                String(filter.active_transaksi_id),
          );
          if (idx === -1) return { modifiedCount: 0 };
          mejaStore[idx] = { ...mejaStore[idx], ...update.$set };
          return { modifiedCount: 1 };
        }) as never,
      ),
    ];
  });

  afterEach(() => {
    for (const spy of spies) spy.mockRestore();
    spies = [];
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.MIDTRANS_SERVER_KEY;
    else process.env.MIDTRANS_SERVER_KEY = originalKey;
    if (originalProd === undefined) delete process.env.MIDTRANS_IS_PRODUCTION;
    else process.env.MIDTRANS_IS_PRODUCTION = originalProd;
  });

  test("creates QRIS charge leaving transaction unpaid and reuses active pending QR", async () => {
    let chargeCalls = 0;
    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      chargeCalls += 1;
      const body = JSON.parse(String(init?.body)) as {
        transaction_details: { order_id: string; gross_amount: number };
      };
      return new Response(
        JSON.stringify({
          status_code: "201",
          order_id: body.transaction_details.order_id,
          transaction_id: `gw-${chargeCalls}`,
          transaction_status: "pending",
          gross_amount: `${body.transaction_details.gross_amount}.00`,
          qr_string: "QR-STRING-ABC",
        }),
        { status: 201 },
      );
    }) as typeof fetch;

    const unauth = await app.request(`/api/v1/transaksi/${trxId}/bayar/qris`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nominal: 20000 }),
    });
    expect(unauth.status).toBe(401);

    const createRes = await app.request(
      `/api/v1/transaksi/${trxId}/bayar/qris`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cashierToken}`,
        },
        body: JSON.stringify({ nominal: 20000 }),
      },
    );
    expect(createRes.status).toBe(201);
    const createJson = (await createRes.json()) as {
      data: { reused: boolean; pembayaran: MockPembayaran };
    };
    expect(createJson.data.reused).toBe(false);
    expect(createJson.data.pembayaran.status).toBe("PENDING");
    expect(createJson.data.pembayaran.provider).toBe("MIDTRANS");
    expect(transaksiStore[0].status_transaksi).toBe("Belum Bayar");
    expect(mejaStore[0].status_meja).toBe("terisi");

    // Second call with same nominal reuses active QR without hitting Midtrans again
    const reuseRes = await app.request(`/api/v1/transaksi/${trxId}/bayar/qris`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cashierToken}`,
      },
      body: JSON.stringify({ nominal: 20000 }),
    });
    expect(reuseRes.status).toBe(200);
    const reuseJson = (await reuseRes.json()) as {
      data: { reused: boolean; pembayaran: { external_order_id: string } };
    };
    expect(reuseJson.data.reused).toBe(true);
    expect(reuseJson.data.pembayaran.external_order_id).toBe(
      createJson.data.pembayaran.external_order_id ?? "",
    );
    expect(chargeCalls).toBe(1);
  });

  test("webhook verifies signature, validates gross_amount, settles idempotently, and frees table", async () => {
    const orderId = "OPKUS-WEBHOOK-1";
    pembayaranStore.push({
      _id: new Types.ObjectId(),
      id_transaksi: trxId,
      id_user: "cashier-1",
      jenis: "LANGSUNG",
      metode: "QRIS",
      provider: "MIDTRANS",
      nominal: 20000,
      status: "PENDING",
      external_order_id: orderId,
      createdAt: new Date(),
    });

    const badSigRes = await app.request("/api/webhooks/midtrans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        order_id: orderId,
        status_code: "200",
        gross_amount: "20000.00",
        transaction_status: "settlement",
        signature_key: "invalid-signature",
      }),
    });
    expect(badSigRes.status).toBe(401);

    const mismatchSig = computeMidtransSignature(
      orderId,
      "200",
      "15000.00",
      TEST_SERVER_KEY,
    );
    const mismatchRes = await app.request("/api/webhooks/midtrans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        order_id: orderId,
        status_code: "200",
        gross_amount: "15000.00",
        transaction_status: "settlement",
        signature_key: mismatchSig,
      }),
    });
    expect(mismatchRes.status).toBe(400);

    const validSig = computeMidtransSignature(
      orderId,
      "200",
      "20000.00",
      TEST_SERVER_KEY,
    );
    const payload = {
      order_id: orderId,
      status_code: "200",
      gross_amount: "20000.00",
      transaction_status: "settlement",
      transaction_id: "mid-tx-99",
      signature_key: validSig,
    };

    const okRes = await app.request("/api/webhooks/midtrans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    expect(okRes.status).toBe(200);
    expect(transaksiStore[0].status_transaksi).toBe("Selesai");
    expect(transaksiStore[0].sisa_tagihan.toString()).toBe("0");
    expect(mejaStore[0].status_meja).toBe("kosong");
    expect(mejaStore[0].active_transaksi_id).toBeNull();

    // Duplicate webhook -> idempotent 200 without modifying anything
    const dupRes = await app.request("/api/webhooks/midtrans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    expect(dupRes.status).toBe(200);
    const dupJson = (await dupRes.json()) as {
      data: { idempotent: boolean };
    };
    expect(dupJson.data.idempotent).toBe(true);
  });

  test("webhook flags late payment for reconciliation without affecting new guest table", async () => {
    const newGuestTrxId = new Types.ObjectId();
    mejaStore[0].active_transaksi_id = newGuestTrxId;
    transaksiStore[0].status_transaksi = "Selesai";
    transaksiStore[0].sisa_tagihan = dec(0);

    const orderId = "OPKUS-LATE-1";
    pembayaranStore.push({
      _id: new Types.ObjectId(),
      id_transaksi: trxId,
      id_user: "cashier-1",
      jenis: "LANGSUNG",
      metode: "QRIS",
      provider: "MIDTRANS",
      nominal: 20000,
      status: "PENDING",
      external_order_id: orderId,
      createdAt: new Date(),
    });

    const sig = computeMidtransSignature(
      orderId,
      "200",
      "20000.00",
      TEST_SERVER_KEY,
    );
    const res = await app.request("/api/webhooks/midtrans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        order_id: orderId,
        status_code: "200",
        gross_amount: "20000.00",
        transaction_status: "settlement",
        signature_key: sig,
      }),
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      data: { perlu_rekonsiliasi: boolean };
    };
    expect(json.data.perlu_rekonsiliasi).toBe(true);
    expect(transaksiStore[0].sisa_tagihan.toString()).toBe("0");
    expect(mejaStore[0].status_meja).toBe("terisi");
    expect(String(mejaStore[0].active_transaksi_id)).toBe(String(newGuestTrxId));
  });

  test("GET /api/v1/pembayaran/:id/sync reconciles Midtrans status and rejects manual payments", async () => {
    const manualRes = await app.request(
      `/api/v1/pembayaran/${manualPayId}/sync`,
      { headers: { Authorization: `Bearer ${cashierToken}` } },
    );
    expect(manualRes.status).toBe(400);

    const payId = new Types.ObjectId();
    const orderId = "OPKUS-SYNC-1";
    pembayaranStore.push({
      _id: payId,
      id_transaksi: trxId,
      id_user: "cashier-1",
      jenis: "LANGSUNG",
      metode: "QRIS",
      provider: "MIDTRANS",
      nominal: 20000,
      status: "PENDING",
      external_order_id: orderId,
      createdAt: new Date(),
    });

    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          status_code: "200",
          order_id: orderId,
          transaction_id: "mid-sync-1",
          transaction_status: "expire",
          gross_amount: "20000.00",
        }),
        { status: 200 },
      )) as unknown as typeof fetch;

    const syncRes = await app.request(`/api/v1/pembayaran/${payId}/sync`, {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    expect(syncRes.status).toBe(200);
    const syncJson = (await syncRes.json()) as {
      data: { pembayaran: { status: string } };
    };
    expect(syncJson.data.pembayaran.status).toBe("EXPIRED");
  });
});
