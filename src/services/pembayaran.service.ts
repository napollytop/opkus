import { randomBytes } from "node:crypto";
import mongoose, { Types } from "mongoose";
import { MejaModel } from "../models/meja";
import { PembayaranModel, type MetodePembayaran } from "../models/pembayaran";
import { TransaksiModel } from "../models/transaksi";
import {
  createQrisCharge,
  getTransactionStatus,
  mapMidtransStatus,
  verifySignature,
} from "./midtrans.service";

export class PembayaranError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 401 | 404 | 409,
  ) {
    super(message);
    this.name = "PembayaranError";
  }
}

type BayarInput = {
  nominal: unknown;
  metode: unknown;
  uang_diterima?: unknown;
};

type KasbonInput = {
  nama_pelanggan_kasbon: unknown;
  no_hp_kasbon: unknown;
};

type PreparedPayment = {
  nominal: number;
  metode: MetodePembayaran;
  uangDiterima?: number;
  kembalian?: number;
};

function validateNominal(value: unknown, field = "nominal"): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value <= 0
  ) {
    throw new PembayaranError(`${field} harus berupa angka bulat lebih dari 0`, 400);
  }
  return value;
}

function validateMetode(value: unknown): MetodePembayaran {
  if (value !== "TUNAI" && value !== "QRIS") {
    throw new PembayaranError("metode harus TUNAI atau QRIS", 400);
  }
  return value;
}

export function preparePayment(input: BayarInput): PreparedPayment {
  const nominal = validateNominal(input.nominal);
  const metode = validateMetode(input.metode);

  if (metode === "TUNAI") {
    const uangDiterima = validateNominal(input.uang_diterima, "uang_diterima");
    if (uangDiterima < nominal) {
      throw new PembayaranError("uang_diterima kurang dari nominal pembayaran", 400);
    }
    return { nominal, metode, uangDiterima, kembalian: uangDiterima - nominal };
  }

  if (input.uang_diterima !== undefined) {
    throw new PembayaranError("uang_diterima hanya berlaku untuk pembayaran tunai", 400);
  }

  return { nominal, metode };
}

export function calculateRemaining(balance: number, payment: number): number {
  if (payment > balance) {
    throw new PembayaranError("nominal melebihi sisa tagihan", 400);
  }
  return balance - payment;
}

function toAmount(value: Types.Decimal128 | number): number {
  const amount = Number(value.toString());
  if (!Number.isSafeInteger(amount) || amount < 0) {
    throw new PembayaranError("nilai tagihan transaksi tidak valid", 409);
  }
  return amount;
}

function toDecimal(value: number): Types.Decimal128 {
  return mongoose.Types.Decimal128.fromString(String(value));
}

async function cancelPendingQris(
  transaksiId: Types.ObjectId,
  session: mongoose.ClientSession,
): Promise<void> {
  await PembayaranModel.updateMany(
    {
      id_transaksi: transaksiId,
      metode: "QRIS",
      status: "PENDING",
    },
    { $set: { status: "CANCELLED" } },
    { session },
  );
}

export async function bayarTransaksi(
  transaksiId: string,
  userId: string,
  input: BayarInput,
) {
  if (!mongoose.isValidObjectId(transaksiId)) {
    throw new PembayaranError("ID transaksi tidak valid", 400);
  }

  const { nominal, metode, uangDiterima, kembalian } = preparePayment(input);

  const session = await mongoose.startSession();
  let result: Record<string, unknown> | undefined;

  try {
    await session.withTransaction(async () => {
      const transaksi = await TransaksiModel.findById(transaksiId).session(session);
      if (!transaksi) {
        throw new PembayaranError("transaksi tidak ditemukan", 404);
      }
      if (transaksi.status_transaksi !== "Belum Bayar") {
        throw new PembayaranError(
          "transaksi ini tidak dalam status yang dapat dibayar langsung",
          409,
        );
      }

      const sisaTagihan = toAmount(transaksi.sisa_tagihan);
      const sisaBaru = calculateRemaining(sisaTagihan, nominal);
      const transaksiTerbaru = await TransaksiModel.findOneAndUpdate(
        {
          _id: transaksi._id,
          status_transaksi: "Belum Bayar",
          sisa_tagihan: transaksi.sisa_tagihan,
        },
        {
          $set: {
            sisa_tagihan: toDecimal(sisaBaru),
            ...(sisaBaru === 0 ? { status_transaksi: "Selesai" } : {}),
          },
        },
        { new: true, session, runValidators: true },
      );

      if (!transaksiTerbaru) {
        throw new PembayaranError("transaksi berubah; silakan coba lagi", 409);
      }

      await cancelPendingQris(transaksi._id, session);

      const [pembayaran] = await PembayaranModel.create(
        [
          {
            id_transaksi: transaksi._id,
            id_user: userId,
            jenis: "LANGSUNG",
            metode,
            provider: "MANUAL",
            nominal,
            uang_diterima: uangDiterima,
            kembalian,
            status: "PAID",
            paid_at: new Date(),
          },
        ],
        { session },
      );

      if (sisaBaru === 0) {
        await MejaModel.updateOne(
          {
            _id: transaksi.id_meja,
            active_transaksi_id: transaksi._id,
          },
          {
            $set: {
              status_meja: "kosong",
              active_transaksi_id: null,
            },
          },
          { session },
        );
      }

      result = {
        transaksi: transaksiTerbaru,
        pembayaran,
      };
    });
  } finally {
    await session.endSession();
  }

  return result;
}

export async function ajukanKasbon(
  transaksiId: string,
  input: KasbonInput,
) {
  if (!mongoose.isValidObjectId(transaksiId)) {
    throw new PembayaranError("ID transaksi tidak valid", 400);
  }
  if (
    typeof input.nama_pelanggan_kasbon !== "string" ||
    !input.nama_pelanggan_kasbon.trim() ||
    typeof input.no_hp_kasbon !== "string" ||
    !input.no_hp_kasbon.trim()
  ) {
    throw new PembayaranError("nama dan nomor HP pelanggan wajib diisi untuk kasbon", 400);
  }
  const namaPelanggan = input.nama_pelanggan_kasbon.trim();
  const noHpPelanggan = input.no_hp_kasbon.trim();

  const session = await mongoose.startSession();
  let result: Record<string, unknown> | undefined;

  try {
    await session.withTransaction(async () => {
      const transaksi = await TransaksiModel.findById(transaksiId).session(session);
      if (!transaksi) {
        throw new PembayaranError("transaksi tidak ditemukan", 404);
      }
      if (
        transaksi.status_transaksi !== "Belum Bayar" ||
        toAmount(transaksi.sisa_tagihan) === 0
      ) {
        throw new PembayaranError("transaksi tidak dapat diajukan sebagai kasbon", 409);
      }

      const transaksiKasbon = await TransaksiModel.findOneAndUpdate(
        {
          _id: transaksi._id,
          status_transaksi: "Belum Bayar",
          sisa_tagihan: transaksi.sisa_tagihan,
        },
        {
          $set: {
            status_transaksi: "Kasbon",
            nama_pelanggan_kasbon: namaPelanggan,
            no_hp_kasbon: noHpPelanggan,
          },
        },
        { new: true, session, runValidators: true },
      );
      if (!transaksiKasbon) {
        throw new PembayaranError("transaksi berubah; silakan coba lagi", 409);
      }

      await cancelPendingQris(transaksi._id, session);
      await MejaModel.updateOne(
        {
          _id: transaksi.id_meja,
          active_transaksi_id: transaksi._id,
        },
        {
          $set: {
            status_meja: "kosong",
            active_transaksi_id: null,
          },
        },
        { session },
      );

      result = { transaksi: transaksiKasbon };
    });
  } finally {
    await session.endSession();
  }

  return result;
}

export async function bayarKasbon(
  transaksiId: string,
  userId: string,
  input: BayarInput,
) {
  if (!mongoose.isValidObjectId(transaksiId)) {
    throw new PembayaranError("ID transaksi tidak valid", 400);
  }

  const { nominal, metode, uangDiterima, kembalian } = preparePayment(input);

  const session = await mongoose.startSession();
  let result: Record<string, unknown> | undefined;

  try {
    await session.withTransaction(async () => {
      const transaksi = await TransaksiModel.findById(transaksiId).session(session);
      if (!transaksi) {
        throw new PembayaranError("transaksi tidak ditemukan", 404);
      }
      if (transaksi.status_transaksi !== "Kasbon" && transaksi.status_transaksi !== "Cicilan") {
        throw new PembayaranError("transaksi bukan kasbon yang masih memiliki tagihan", 409);
      }

      const sisaTagihan = toAmount(transaksi.sisa_tagihan);
      const sisaBaru = calculateRemaining(sisaTagihan, nominal);
      const transaksiTerbaru = await TransaksiModel.findOneAndUpdate(
        {
          _id: transaksi._id,
          status_transaksi: transaksi.status_transaksi,
          sisa_tagihan: transaksi.sisa_tagihan,
        },
        {
          $set: {
            sisa_tagihan: toDecimal(sisaBaru),
            status_transaksi: sisaBaru === 0 ? "Selesai" : "Cicilan",
          },
        },
        { new: true, session, runValidators: true },
      );
      if (!transaksiTerbaru) {
        throw new PembayaranError("transaksi berubah; silakan coba lagi", 409);
      }

      const [pembayaran] = await PembayaranModel.create(
        [
          {
            id_transaksi: transaksi._id,
            id_user: userId,
            jenis: "PELUNASAN_KASBON",
            metode,
            provider: "MANUAL",
            nominal,
            uang_diterima: uangDiterima,
            kembalian,
            status: "PAID",
            paid_at: new Date(),
          },
        ],
        { session },
      );

      result = {
        transaksi: transaksiTerbaru,
        pembayaran,
      };
    });
  } finally {
    await session.endSession();
  }

  return result;
}

export type MidtransNotificationPayload = {
  order_id?: unknown;
  status_code?: unknown;
  gross_amount?: unknown;
  signature_key?: unknown;
  transaction_status?: unknown;
  transaction_id?: unknown;
  fraud_status?: unknown;
  [key: string]: unknown;
};

function generateExternalOrderId(transaksiId: string): string {
  const suffix = randomBytes(3).toString("hex");
  return `OPKUS-${transaksiId}-${Date.now()}-${suffix}`;
}

export async function buatPembayaranQris(
  transaksiId: string,
  userId: string,
  input: { nominal?: unknown },
) {
  if (!mongoose.isValidObjectId(transaksiId)) {
    throw new PembayaranError("ID transaksi tidak valid", 400);
  }

  const nominal = validateNominal(input.nominal);

  const transaksi = await TransaksiModel.findById(transaksiId);
  if (!transaksi) {
    throw new PembayaranError("transaksi tidak ditemukan", 404);
  }
  if (transaksi.status_transaksi !== "Belum Bayar") {
    throw new PembayaranError(
      "transaksi ini tidak dalam status yang dapat dibayar dengan QRIS",
      409,
    );
  }

  const sisaTagihan = toAmount(transaksi.sisa_tagihan);
  calculateRemaining(sisaTagihan, nominal);

  const now = new Date();
  const pendingExisting = await PembayaranModel.findOne({
    id_transaksi: transaksi._id,
    metode: "QRIS",
    provider: "MIDTRANS",
    status: "PENDING",
  }).sort({ createdAt: -1 });

  if (pendingExisting) {
    const notExpired =
      pendingExisting.expired_at && new Date(pendingExisting.expired_at) > now;
    if (notExpired && pendingExisting.nominal === nominal) {
      return {
        reused: true,
        pembayaran: pendingExisting,
      };
    }

    await PembayaranModel.updateOne(
      { _id: pendingExisting._id, status: "PENDING" },
      { $set: { status: notExpired ? "CANCELLED" : "EXPIRED" } },
    );
  }

  const externalOrderId = generateExternalOrderId(String(transaksi._id));
  const charge = await createQrisCharge(externalOrderId, nominal);

  const pembayaran = await PembayaranModel.create({
    id_transaksi: transaksi._id,
    id_user: userId,
    jenis: "LANGSUNG",
    metode: "QRIS",
    provider: "MIDTRANS",
    nominal,
    status: "PENDING",
    external_order_id: charge.order_id,
    gateway_transaction_id: charge.transaction_id,
    qris_payload: charge.qris_payload,
    expired_at: charge.expired_at,
    is_sandbox: charge.is_sandbox,
  });

  return {
    reused: false,
    pembayaran,
  };
}

export async function prosesStatusPembayaranMidtrans(
  payload: MidtransNotificationPayload,
  options?: { skipSignatureVerification?: boolean },
) {
  const orderId =
    typeof payload.order_id === "string" ? payload.order_id.trim() : "";
  const statusCode =
    typeof payload.status_code === "string" ? payload.status_code.trim() : "";
  const grossAmountStr =
    typeof payload.gross_amount === "string"
      ? payload.gross_amount.trim()
      : "";
  const signatureKey =
    typeof payload.signature_key === "string"
      ? payload.signature_key.trim()
      : "";
  const transactionStatus =
    typeof payload.transaction_status === "string"
      ? payload.transaction_status.trim()
      : "";
  const fraudStatus =
    typeof payload.fraud_status === "string"
      ? payload.fraud_status.trim()
      : undefined;
  const gatewayTransactionId =
    typeof payload.transaction_id === "string"
      ? payload.transaction_id.trim()
      : undefined;

  if (!orderId || !transactionStatus) {
    throw new PembayaranError(
      "order_id dan transaction_status wajib diisi",
      400,
    );
  }

  if (!options?.skipSignatureVerification) {
    if (!statusCode || !grossAmountStr || !signatureKey) {
      throw new PembayaranError(
        "status_code, gross_amount, dan signature_key wajib diisi",
        400,
      );
    }

    const valid = verifySignature(
      orderId,
      statusCode,
      grossAmountStr,
      signatureKey,
    );
    if (!valid) {
      throw new PembayaranError("signature webhook Midtrans tidak valid", 401);
    }
  }

  const pembayaran = await PembayaranModel.findOne({
    external_order_id: orderId,
    provider: "MIDTRANS",
  });
  if (!pembayaran) {
    throw new PembayaranError("pembayaran Midtrans tidak ditemukan", 404);
  }

  if (grossAmountStr) {
    const grossAmountNum = Number(grossAmountStr);
    if (!Number.isFinite(grossAmountNum) || grossAmountNum !== pembayaran.nominal) {
      throw new PembayaranError(
        "gross_amount tidak sesuai dengan nominal pembayaran",
        400,
      );
    }
  }

  // Idempotency: already settled payments are acknowledged without reprocessing.
  if (pembayaran.status === "PAID") {
    return {
      idempotent: true,
      perlu_rekonsiliasi: Boolean(pembayaran.perlu_rekonsiliasi),
      pembayaran,
    };
  }

  const nextStatus = mapMidtransStatus(transactionStatus, fraudStatus);

  if (nextStatus === "PENDING") {
    return {
      idempotent: true,
      perlu_rekonsiliasi: false,
      pembayaran,
    };
  }

  if (nextStatus !== "PAID") {
    const updated = await PembayaranModel.findOneAndUpdate(
      { _id: pembayaran._id, status: "PENDING" },
      {
        $set: {
          status: nextStatus,
          ...(gatewayTransactionId
            ? { gateway_transaction_id: gatewayTransactionId }
            : {}),
          raw_webhook: payload,
        },
      },
      { new: true },
    );

    return {
      idempotent: !updated,
      perlu_rekonsiliasi: false,
      pembayaran: updated ?? pembayaran,
    };
  }

  // Atomically claim the payment as PAID so duplicate webhooks never double-apply.
  const claimed = await PembayaranModel.findOneAndUpdate(
    { _id: pembayaran._id, status: { $ne: "PAID" } },
    {
      $set: {
        status: "PAID",
        paid_at: new Date(),
        ...(gatewayTransactionId
          ? { gateway_transaction_id: gatewayTransactionId }
          : {}),
        raw_webhook: payload,
      },
    },
    { new: true },
  );

  if (!claimed) {
    return {
      idempotent: true,
      perlu_rekonsiliasi: Boolean(pembayaran.perlu_rekonsiliasi),
      pembayaran,
    };
  }

  const transaksi = await TransaksiModel.findById(pembayaran.id_transaksi);
  const canSettle =
    transaksi &&
    transaksi.status_transaksi === "Belum Bayar" &&
    toAmount(transaksi.sisa_tagihan) >= pembayaran.nominal;

  if (!canSettle || !transaksi) {
    // Late payment guard: keep payment recorded and flag for manual reconciliation/refund.
    const flagged = await PembayaranModel.findByIdAndUpdate(
      claimed._id,
      { $set: { perlu_rekonsiliasi: true } },
      { new: true },
    );
    return {
      idempotent: false,
      perlu_rekonsiliasi: true,
      pembayaran: flagged ?? claimed,
    };
  }

  const sisaTagihan = toAmount(transaksi.sisa_tagihan);
  const sisaBaru = sisaTagihan - pembayaran.nominal;
  const transaksiTerbaru = await TransaksiModel.findOneAndUpdate(
    {
      _id: transaksi._id,
      status_transaksi: "Belum Bayar",
      sisa_tagihan: transaksi.sisa_tagihan,
    },
    {
      $set: {
        sisa_tagihan: toDecimal(sisaBaru),
        ...(sisaBaru === 0 ? { status_transaksi: "Selesai" } : {}),
      },
    },
    { new: true, runValidators: true },
  );

  if (!transaksiTerbaru) {
    const flagged = await PembayaranModel.findByIdAndUpdate(
      claimed._id,
      { $set: { perlu_rekonsiliasi: true } },
      { new: true },
    );
    return {
      idempotent: false,
      perlu_rekonsiliasi: true,
      pembayaran: flagged ?? claimed,
    };
  }

  if (sisaBaru === 0 && pembayaran.jenis === "LANGSUNG") {
    await MejaModel.updateOne(
      {
        _id: transaksi.id_meja,
        active_transaksi_id: transaksi._id,
      },
      {
        $set: {
          status_meja: "kosong",
          active_transaksi_id: null,
        },
      },
    );
  }

  return {
    idempotent: false,
    perlu_rekonsiliasi: false,
    pembayaran: claimed,
    transaksi: transaksiTerbaru,
  };
}

export async function sinkronisasiPembayaranMidtrans(pembayaranId: string) {
  if (!mongoose.isValidObjectId(pembayaranId)) {
    throw new PembayaranError("ID pembayaran tidak valid", 400);
  }

  const pembayaran = await PembayaranModel.findById(pembayaranId);
  if (!pembayaran) {
    throw new PembayaranError("pembayaran tidak ditemukan", 404);
  }
  if (pembayaran.provider !== "MIDTRANS" || !pembayaran.external_order_id) {
    throw new PembayaranError(
      "pembayaran ini bukan transaksi QRIS Midtrans",
      400,
    );
  }

  if (pembayaran.status === "PAID") {
    return {
      idempotent: true,
      perlu_rekonsiliasi: Boolean(pembayaran.perlu_rekonsiliasi),
      pembayaran,
    };
  }

  const statusResult = await getTransactionStatus(pembayaran.external_order_id);
  return prosesStatusPembayaranMidtrans(
    {
      order_id: statusResult.order_id,
      transaction_id: statusResult.transaction_id,
      transaction_status: statusResult.transaction_status,
      fraud_status: statusResult.fraud_status,
      status_code: statusResult.status_code,
      gross_amount: statusResult.gross_amount,
    },
    { skipSignatureVerification: true },
  );
}
