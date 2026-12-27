import { createHash, timingSafeEqual } from "node:crypto";
import type { StatusPembayaran } from "../models/pembayaran";

export class MidtransError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 401 | 500 | 502,
  ) {
    super(message);
    this.name = "MidtransError";
  }
}

export type MidtransConfig = {
  serverKey: string;
  signatureKey: string;
  clientKey?: string;
  isProduction: boolean;
  baseUrl: string;
};

export type MidtransAction = {
  name?: string;
  method?: string;
  url?: string;
};

export type MidtransChargeResult = {
  order_id: string;
  transaction_id?: string;
  transaction_status: string;
  gross_amount: string;
  qris_payload?: string;
  expired_at?: Date;
  is_sandbox: boolean;
  raw: Record<string, unknown>;
};

export type MidtransStatusResult = {
  order_id: string;
  transaction_id?: string;
  transaction_status: string;
  fraud_status?: string;
  status_code?: string;
  gross_amount: string;
  signature_key?: string;
  raw: Record<string, unknown>;
};

export function getMidtransConfig(): MidtransConfig {
  const serverKey = process.env.MIDTRANS_SERVER_KEY?.trim() ?? "";
  if (!serverKey) {
    throw new MidtransError("MIDTRANS_SERVER_KEY belum dikonfigurasi", 500);
  }

  const clientKey = process.env.MIDTRANS_CLIENT_KEY?.trim() || undefined;
  const signatureKey =
    process.env.MIDTRANS_SIGNATURE_KEY?.trim() || serverKey;
  const isProduction =
    process.env.MIDTRANS_IS_PRODUCTION?.trim().toLowerCase() === "true";
  const baseUrl = isProduction
    ? "https://api.midtrans.com"
    : "https://api.sandbox.midtrans.com";

  return {
    serverKey,
    signatureKey,
    clientKey,
    isProduction,
    baseUrl,
  };
}

export function buildBasicAuthHeader(serverKey: string): string {
  const encoded = Buffer.from(`${serverKey}:`).toString("base64");
  return `Basic ${encoded}`;
}

export function computeMidtransSignature(
  orderId: string,
  statusCode: string,
  grossAmount: string,
  serverKey: string,
): string {
  return createHash("sha512")
    .update(`${orderId}${statusCode}${grossAmount}${serverKey}`)
    .digest("hex");
}

export function verifySignature(
  orderId: string,
  statusCode: string,
  grossAmount: string,
  signatureKey: string,
  secretKey?: string,
): boolean {
  const key = secretKey?.trim() || getMidtransConfig().signatureKey;
  if (!orderId || !statusCode || !grossAmount || !signatureKey || !key) {
    return false;
  }

  const expected = computeMidtransSignature(
    orderId,
    statusCode,
    grossAmount,
    key,
  );

  const expectedBuf = Buffer.from(expected, "utf8");
  const receivedBuf = Buffer.from(signatureKey.trim().toLowerCase(), "utf8");

  if (expectedBuf.length !== receivedBuf.length) {
    return false;
  }

  return timingSafeEqual(expectedBuf, receivedBuf);
}

export function mapMidtransStatus(
  transactionStatus: string,
  fraudStatus?: string,
): StatusPembayaran {
  const normalized = transactionStatus.trim().toLowerCase();
  const fraud = fraudStatus?.trim().toLowerCase();

  switch (normalized) {
    case "settlement":
      return "PAID";
    case "capture":
      return fraud === "challenge" ? "PENDING" : "PAID";
    case "pending":
      return "PENDING";
    case "expire":
      return "EXPIRED";
    case "cancel":
      return "CANCELLED";
    case "deny":
    case "failure":
      return "FAILED";
    default:
      return "PENDING";
  }
}

function parseExpiryTime(value: unknown): Date | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const trimmed = value.trim();
  // Midtrans returns "YYYY-MM-DD HH:mm:ss" in WIB (UTC+07:00) without timezone suffix.
  const isoCandidate = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)
    ? `${trimmed.replace(" ", "T")}+07:00`
    : trimmed;
  const date = new Date(isoCandidate);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function extractQrisPayload(data: Record<string, unknown>): string | undefined {
  if (typeof data.qr_string === "string" && data.qr_string.trim()) {
    return data.qr_string.trim();
  }

  if (Array.isArray(data.actions)) {
    const qrAction = (data.actions as MidtransAction[]).find(
      (action) =>
        action?.name === "generate-qr-code" &&
        typeof action.url === "string" &&
        action.url.trim(),
    );
    if (qrAction?.url) {
      return qrAction.url.trim();
    }
  }

  return undefined;
}

export async function createQrisCharge(
  orderId: string,
  amount: number,
  options?: { expiryMinutes?: number; fetchImpl?: typeof fetch },
): Promise<MidtransChargeResult> {
  if (!orderId.trim()) {
    throw new MidtransError("orderId wajib diisi", 400);
  }
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new MidtransError("nominal QRIS harus berupa angka bulat > 0", 400);
  }

  const config = getMidtransConfig();
  const fetchFn = options?.fetchImpl ?? fetch;
  const expiryMinutes = options?.expiryMinutes ?? 15;

  const response = await fetchFn(`${config.baseUrl}/v2/charge`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: buildBasicAuthHeader(config.serverKey),
    },
    body: JSON.stringify({
      payment_type: "qris",
      transaction_details: {
        order_id: orderId,
        gross_amount: amount,
      },
      custom_expiry: {
        expiry_duration: expiryMinutes,
        unit: "minute",
      },
    }),
  });

  const data = (await response.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  const statusCodeNum = Number(data.status_code ?? response.status);

  if (!response.ok || (Number.isFinite(statusCodeNum) && statusCodeNum >= 400)) {
    const message =
      typeof data.status_message === "string" && data.status_message.trim()
        ? data.status_message.trim()
        : "gagal membuat transaksi QRIS di Midtrans";
    throw new MidtransError(message, 502);
  }

  return {
    order_id: typeof data.order_id === "string" ? data.order_id : orderId,
    transaction_id:
      typeof data.transaction_id === "string" ? data.transaction_id : undefined,
    transaction_status:
      typeof data.transaction_status === "string"
        ? data.transaction_status
        : "pending",
    gross_amount:
      typeof data.gross_amount === "string"
        ? data.gross_amount
        : String(amount),
    qris_payload: extractQrisPayload(data),
    expired_at:
      parseExpiryTime(data.expiry_time) ??
      new Date(Date.now() + expiryMinutes * 60_000),
    is_sandbox: !config.isProduction,
    raw: data,
  };
}

export async function getTransactionStatus(
  orderId: string,
  options?: { fetchImpl?: typeof fetch },
): Promise<MidtransStatusResult> {
  if (!orderId.trim()) {
    throw new MidtransError("orderId wajib diisi", 400);
  }

  const config = getMidtransConfig();
  const fetchFn = options?.fetchImpl ?? fetch;

  const response = await fetchFn(
    `${config.baseUrl}/v2/${encodeURIComponent(orderId)}/status`,
    {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: buildBasicAuthHeader(config.serverKey),
      },
    },
  );

  const data = (await response.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  const statusCodeNum = Number(data.status_code ?? response.status);

  if (!response.ok || (Number.isFinite(statusCodeNum) && statusCodeNum >= 400)) {
    const message =
      typeof data.status_message === "string" && data.status_message.trim()
        ? data.status_message.trim()
        : "gagal mengambil status pembayaran dari Midtrans";
    throw new MidtransError(message, 502);
  }

  return {
    order_id: typeof data.order_id === "string" ? data.order_id : orderId,
    transaction_id:
      typeof data.transaction_id === "string" ? data.transaction_id : undefined,
    transaction_status:
      typeof data.transaction_status === "string"
        ? data.transaction_status
        : "pending",
    fraud_status:
      typeof data.fraud_status === "string" ? data.fraud_status : undefined,
    status_code:
      typeof data.status_code === "string" ? data.status_code : undefined,
    gross_amount:
      typeof data.gross_amount === "string" ? data.gross_amount : "",
    signature_key:
      typeof data.signature_key === "string" ? data.signature_key : undefined,
    raw: data,
  };
}
