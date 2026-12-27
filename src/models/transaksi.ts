import { Schema, Types, model, models } from "mongoose";

export type StatusTransaksi =
  | "Dipesan"
  | "Belum Bayar"
  | "Kasbon"
  | "Cicilan"
  | "Lunas"
  | "Selesai"
  | "Dibatalkan";

export interface ItemTransaksi {
  id_menu: Types.ObjectId;
  nama_menu_snapshot: string;
  harga_satuan_snapshot: Types.Decimal128;
  jumlah: number;
  subtotal: Types.Decimal128;
}

export interface Transaksi {
  id_meja: Types.ObjectId;
  id_user: string;
  items: ItemTransaksi[];
  total_harga: Types.Decimal128;
  sisa_tagihan: Types.Decimal128;
  status_transaksi: StatusTransaksi;
  nama_pelanggan_kasbon?: string;
  no_hp_kasbon?: string;
  waktu_transaksi: Date;
}

const itemTransaksiSchema = new Schema<ItemTransaksi>(
  {
    id_menu: {
      type: Schema.Types.ObjectId,
      ref: "Menu",
      required: true,
    },
    nama_menu_snapshot: {
      type: String,
      required: true,
    },
    harga_satuan_snapshot: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    jumlah: {
      type: Number,
      required: true,
      min: 1,
    },
    subtotal: {
      type: Schema.Types.Decimal128,
      required: true,
    },
  },
  { _id: false },
);

const transaksiSchema = new Schema<Transaksi>(
  {
    id_meja: {
      type: Schema.Types.ObjectId,
      ref: "Meja",
      required: true,
    },
    id_user: {
      type: String,
      required: true,
    },
    items: {
      type: [itemTransaksiSchema],
      required: true,
      validate: {
        validator: (items: ItemTransaksi[]) => items.length > 0,
        message: "Transaksi harus memiliki minimal satu item",
      },
    },
    total_harga: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    sisa_tagihan: {
      type: Schema.Types.Decimal128,
      required: true,
    },
    status_transaksi: {
      type: String,
      enum: [
        "Dipesan",
        "Belum Bayar",
        "Kasbon",
        "Cicilan",
        "Lunas",
        "Selesai",
        "Dibatalkan",
      ],
      default: "Belum Bayar",
      required: true,
    },
    nama_pelanggan_kasbon: {
      type: String,
    },
    no_hp_kasbon: {
      type: String,
    },
    waktu_transaksi: {
      type: Date,
      default: Date.now,
      required: true,
    },
  },
  { timestamps: true },
);

transaksiSchema.index({ status_transaksi: 1, waktu_transaksi: 1 });

export const TransaksiModel = models.Transaksi || model<Transaksi>("Transaksi", transaksiSchema);