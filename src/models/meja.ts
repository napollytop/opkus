import mongoose, {Schema, Types, model, models} from "mongoose";

export interface Meja{
    nomor_meja: string;
    status_meja: "kosong" | "terisi";
    active_transaksi_id: Types.ObjectId | null;
}

const schema = new Schema<Meja>(
    {
        nomor_meja: {type: String, unique: true},
        status_meja:{
            type: String,
            enum: ["kosong", "terisi"],
            default: "kosong",
        },
        active_transaksi_id: {
            type: Schema.Types.ObjectId,
            ref: "Transaksi",
            default: null,
        }
    });

export const MejaModel = models.Meja || model<Meja>("Meja", schema);