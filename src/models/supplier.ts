import { Schema, model, models } from "mongoose";

export interface Supplier {
  nama_supplier: string;
  kategori_barang: string;
  no_kontak: string;
  alamat: string;
  kecamatan: string;
  latitude: number;
  longitude: number;
  createdAt?: Date;
  updatedAt?: Date;
}

const supplierSchema = new Schema<Supplier>(
  {
    nama_supplier: {
      type: String,
      required: true,
      trim: true,
    },
    kategori_barang: {
      type: String,
      required: true,
      trim: true,
    },
    no_kontak: {
      type: String,
      required: true,
      trim: true,
    },
    alamat: {
      type: String,
      required: true,
      trim: true,
    },
    kecamatan: {
      type: String,
      required: true,
      trim: true,
    },
    latitude: {
      type: Number,
      required: true,
      min: -90,
      max: 90,
    },
    longitude: {
      type: Number,
      required: true,
      min: -180,
      max: 180,
    },
  },
  { timestamps: true },
);

supplierSchema.index({ kecamatan: 1, kategori_barang: 1 });
supplierSchema.index({ nama_supplier: 1 });

export const SupplierModel =
  models.Supplier || model<Supplier>("Supplier", supplierSchema);
