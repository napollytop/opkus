import { Schema, Types, model, models } from "mongoose";

export interface BarangStok {
  id_supplier: Types.ObjectId;
  nama_barang: string;
  satuan: string;
  jumlah_stok: number;
  stok_minimum: number;
  createdAt?: Date;
  updatedAt?: Date;
}

const barangStokSchema = new Schema<BarangStok>(
  {
    id_supplier: {
      type: Schema.Types.ObjectId,
      ref: "Supplier",
      required: true,
      index: true,
    },
    nama_barang: {
      type: String,
      required: true,
      trim: true,
    },
    satuan: {
      type: String,
      required: true,
      trim: true,
    },
    jumlah_stok: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    stok_minimum: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
  },
  { timestamps: true },
);

barangStokSchema.index({ nama_barang: 1 });
barangStokSchema.index({ jumlah_stok: 1, stok_minimum: 1 });

export const BarangStokModel =
  models.BarangStok || model<BarangStok>("BarangStok", barangStokSchema);
