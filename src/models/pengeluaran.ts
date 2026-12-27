import { Schema, model, models } from "mongoose";

export interface Pengeluaran {
  id_user: string;
  tanggal: Date;
  kategori: string;
  nominal: number;
  keterangan?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

const pengeluaranSchema = new Schema<Pengeluaran>(
  {
    id_user: {
      type: String,
      required: true,
    },
    tanggal: {
      type: Date,
      required: true,
    },
    kategori: {
      type: String,
      required: true,
      trim: true,
    },
    nominal: {
      type: Number,
      required: true,
      min: 1,
    },
    keterangan: {
      type: String,
      trim: true,
    },
  },
  { timestamps: true },
);

pengeluaranSchema.index({ tanggal: -1 });
pengeluaranSchema.index({ kategori: 1, tanggal: -1 });

export const PengeluaranModel =
  models.Pengeluaran || model<Pengeluaran>("Pengeluaran", pengeluaranSchema);
