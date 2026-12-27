import { Schema, Types, model, models } from "mongoose";

export type JenisPembayaran = "LANGSUNG" | "PELUNASAN_KASBON";
export type MetodePembayaran = "TUNAI" | "QRIS";
export type ProviderPembayaran = "MANUAL" | "MIDTRANS";
export type StatusPembayaran =
  | "PENDING"
  | "PAID"
  | "EXPIRED"
  | "FAILED"
  | "CANCELLED";

export interface Pembayaran {
  id_transaksi: Types.ObjectId;
  id_user: string;
  jenis: JenisPembayaran;
  metode: MetodePembayaran;
  provider: ProviderPembayaran;
  nominal: number;
  uang_diterima?: number;
  kembalian?: number;
  status: StatusPembayaran;
  external_order_id?: string;
  gateway_transaction_id?: string;
  qris_payload?: string;
  expired_at?: Date;
  paid_at?: Date;
  is_sandbox?: boolean;
  perlu_rekonsiliasi?: boolean;
  raw_webhook?: Record<string, unknown>;
}

const pembayaranSchema = new Schema<Pembayaran>(
  {
    id_transaksi: {
      type: Schema.Types.ObjectId,
      ref: "Transaksi",
      required: true,
      index: true,
    },
    id_user: {
      type: String,
      required: true,
    },
    jenis: {
      type: String,
      enum: ["LANGSUNG", "PELUNASAN_KASBON"],
      required: true,
    },
    metode: {
      type: String,
      enum: ["TUNAI", "QRIS"],
      required: true,
    },
    provider: {
      type: String,
      enum: ["MANUAL", "MIDTRANS"],
      default: "MANUAL",
      required: true,
    },
    nominal: {
      type: Number,
      required: true,
      min: 1,
    },
    uang_diterima: {
      type: Number,
      min: 0,
    },
    kembalian: {
      type: Number,
      min: 0,
    },
    status: {
      type: String,
      enum: ["PENDING", "PAID", "EXPIRED", "FAILED", "CANCELLED"],
      default: "PAID",
      required: true,
    },
    external_order_id: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
    },
    gateway_transaction_id: {
      type: String,
      trim: true,
    },
    qris_payload: {
      type: String,
    },
    expired_at: {
      type: Date,
    },
    paid_at: {
      type: Date,
    },
    is_sandbox: {
      type: Boolean,
    },
    perlu_rekonsiliasi: {
      type: Boolean,
      default: false,
    },
    raw_webhook: {
      type: Schema.Types.Mixed,
      select: false,
    },
  },
  { timestamps: true },
);

export const PembayaranModel =
  models.Pembayaran || model<Pembayaran>("Pembayaran", pembayaranSchema);
