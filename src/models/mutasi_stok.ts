import { Schema, Types, model, models } from "mongoose";

export type JenisMutasiStok = "MASUK" | "KELUAR";

export interface MutasiStok {
  id_barang: Types.ObjectId;
  id_user: string;
  jenis: JenisMutasiStok;
  qty: number;
  stok_sebelum: number;
  stok_sesudah: number;
  keterangan?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

const mutasiStokSchema = new Schema<MutasiStok>(
  {
    id_barang: {
      type: Schema.Types.ObjectId,
      ref: "BarangStok",
      required: true,
      index: true,
    },
    id_user: {
      type: String,
      required: true,
    },
    jenis: {
      type: String,
      enum: ["MASUK", "KELUAR"],
      required: true,
    },
    qty: {
      type: Number,
      required: true,
      min: 1,
    },
    stok_sebelum: {
      type: Number,
      required: true,
      min: 0,
    },
    stok_sesudah: {
      type: Number,
      required: true,
      min: 0,
    },
    keterangan: {
      type: String,
      trim: true,
    },
  },
  { timestamps: true },
);

mutasiStokSchema.index({ id_barang: 1, createdAt: -1 });

export const MutasiStokModel =
  models.MutasiStok || model<MutasiStok>("MutasiStok", mutasiStokSchema);
