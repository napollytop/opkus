import type { Context } from "hono";
import type { AuthVariables } from "../../middlewares/auth.middleware";
import {
  ajukanKasbon,
  bayarKasbon,
  bayarTransaksi,
  buatPembayaranQris,
  PembayaranError,
  prosesStatusPembayaranMidtrans,
  sinkronisasiPembayaranMidtrans,
  type MidtransNotificationPayload,
} from "../../services/pembayaran.service";
import { MidtransError } from "../../services/midtrans.service";

type PaymentRequest = {
  nominal: unknown;
  metode: unknown;
  uang_diterima?: unknown;
};

type KasbonRequest = {
  nama_pelanggan_kasbon: unknown;
  no_hp_kasbon: unknown;
};

async function readJson(c: Context): Promise<Record<string, unknown> | Response> {
  let value: unknown;
  try {
    value = await c.req.json();
  } catch {
    return c.json({ message: "body harus berupa JSON yang valid" }, 400);
  }

  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return c.json({ message: "body request harus berupa object JSON" }, 400);
  }

  return value as Record<string, unknown>;
}

function isResponse(value: Record<string, unknown> | Response): value is Response {
  return value instanceof Response;
}

function handleError(c: Context, error: unknown) {
  if (error instanceof PembayaranError || error instanceof MidtransError) {
    return c.json({ message: error.message }, error.status);
  }
  throw error;
}

export async function postBayarTransaksi(
  c: Context<{ Variables: AuthVariables }>,
) {
  const body = await readJson(c);
  if (isResponse(body)) return body;

  try {
    const data = await bayarTransaksi(
      c.req.param("id") ?? "",
      c.get("user").id,
      body as PaymentRequest,
    );
    return c.json({ message: "pembayaran berhasil dicatat", data }, 201);
  } catch (error) {
    return handleError(c, error);
  }
}

export async function postKasbon(
  c: Context<{ Variables: AuthVariables }>,
) {
  const body = await readJson(c);
  if (isResponse(body)) return body;

  try {
    const data = await ajukanKasbon(
      c.req.param("id") ?? "",
      body as KasbonRequest,
    );
    return c.json({ message: "kasbon berhasil dicatat", data }, 200);
  } catch (error) {
    return handleError(c, error);
  }
}

export async function postBayarKasbon(
  c: Context<{ Variables: AuthVariables }>,
) {
  const body = await readJson(c);
  if (isResponse(body)) return body;

  try {
    const data = await bayarKasbon(
      c.req.param("id") ?? "",
      c.get("user").id,
      body as PaymentRequest,
    );
    return c.json({ message: "pembayaran kasbon berhasil dicatat", data }, 201);
  } catch (error) {
    return handleError(c, error);
  }
}

export async function postBayarQris(
  c: Context<{ Variables: AuthVariables }>,
) {
  const body = await readJson(c);
  if (isResponse(body)) return body;

  try {
    const data = await buatPembayaranQris(
      c.req.param("id") ?? "",
      c.get("user").id,
      body,
    );
    return c.json(
      {
        message: data.reused
          ? "QRIS pembayaran yang aktif dikembalikan"
          : "QRIS pembayaran berhasil dibuat",
        data,
      },
      data.reused ? 200 : 201,
    );
  } catch (error) {
    return handleError(c, error);
  }
}

export async function postMidtransWebhook(c: Context) {
  const body = await readJson(c);
  if (isResponse(body)) return body;

  try {
    const data = await prosesStatusPembayaranMidtrans(
      body as MidtransNotificationPayload,
    );
    return c.json({ message: "webhook Midtrans berhasil diproses", data }, 200);
  } catch (error) {
    return handleError(c, error);
  }
}

export async function getSyncPembayaran(
  c: Context<{ Variables: AuthVariables }>,
) {
  try {
    const data = await sinkronisasiPembayaranMidtrans(c.req.param("id") ?? "");
    return c.json(
      { message: "sinkronisasi status pembayaran berhasil", data },
      200,
    );
  } catch (error) {
    return handleError(c, error);
  }
}
