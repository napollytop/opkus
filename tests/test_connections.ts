import mongoose from "mongoose";
import { ConnectDB } from "../src/database/db";

async function testConnection() {
  try {
    await ConnectDB();
    console.log("State", mongoose.connection.readyState);
  } catch (error) {
    console.log("gagal terkoneksi ke database", error);
  } finally {
    await mongoose.disconnect();
  }
}

testConnection();
