import { Decimal128 } from "mongodb";
import mongoose, { Schema, model, models } from "mongoose";

export interface Menu{
    kode_menu: string;
    nama_menu: string;
    kategori: "makanan" | "minuman";
    harga_satuan: Decimal128;
    status_tersedia: boolean;
}

const schema = new Schema<Menu>(
    {
        kode_menu: {
            type: String,
            required: true,
            unique: true,
            trim: true,
        },
        nama_menu: {type: String, required: true},
        kategori: {
            type: String, 
            enum: ["makanan", "minuman"],
            required: true
        },
        harga_satuan: {type: Schema.Types.Decimal128, required: true, min: 0},
        status_tersedia: {type: Boolean, required: true, default: true}
    },
    {
        timestamps: true,
    }
);

export const MenuModel = models.Menu || model<Menu>("Menu", schema);
