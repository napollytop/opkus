import mongoose from "mongoose";
import { ConnectDB } from "./db";
import { MenuModel } from "../models/menu";

const menus = [
    {
        kode_menu: "M1",
        nama_menu: "karedok",
        kategori: "makanan" as const,
        harga_satuan: 10.000,
        status_tersedia: true,
    },
    {
        kode_menu: "M2",
        nama_menu: "susu ketan",
        kategori: "minuman" as const,
        harga_satuan: 7.000,
        status_tersedia: true,
    },
    {
        kode_menu: "M3",
        nama_menu: "ayam geprek",
        kategori: "makanan" as const,
        harga_satuan: 15.000,
        status_tersedia: true,
    },
];

try{
    await ConnectDB();
    const inserted = await MenuModel.insertMany(menus);
    console.log(`berhasil menambahkan ${inserted.length} menu`);
}catch(error){
    console.error("gagal melakukan seed menu:", error);
    process.exitCode = 1;
}finally{
    await mongoose.disconnect();
}