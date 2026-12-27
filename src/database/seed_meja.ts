import mongoose from "mongoose";
import { ConnectDB } from "./db";
import { MejaModel, type Meja } from "../models/meja";

const meja: Meja[] = [
    {
        nomor_meja: "1",
        status_meja: "kosong",
        active_transaksi_id: null
    },
    {
        nomor_meja: "2",
        status_meja: "kosong",
        active_transaksi_id: null
    }
];

try{
    await ConnectDB();
    const insertedMeja = await MejaModel.insertMany(meja);
    console.log(`berhasil menambahkan ${insertedMeja.length} meja`);

}catch(error){
    console.error("gagal melakukan seed meja: ", error);
    process.exitCode = 1;

}finally{
    await mongoose.disconnect();
}