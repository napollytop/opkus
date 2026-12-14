import mongoose from "mongoose";
import { MongoClient, type Db } from "mongodb";
import "dotenv/config";

let connected = false;
let client: MongoClient | null = null;
let authDb: Db | null = null;

function getMongoUri(): string {
  if (process.env.MONGODB_URI) {
    return process.env.MONGODB_URI;
  }

  const dbUser = process.env.MONGO_USER ?? process.env.USERNAME;
  const dbPass = process.env.MONGO_PASSWORD ?? process.env.PASSWORD;
  const dbHost = process.env.MONGO_HOST ?? process.env.HOST;
  const dbName = process.env.MONGO_DB;

  return `mongodb://${dbUser}:${dbPass}@${dbHost}/${dbName}?authSource=admin`;
}

export async function ConnectDB(): Promise<void> {
  if (connected) return;
  const uri = getMongoUri();
  await mongoose.connect(uri);
  connected = true;
  console.log("mongodb database terkoneksi");
}

export async function getAuthDb(): Promise<Db> {
  if (authDb) return authDb;

  const uri = getMongoUri();
  client = new MongoClient(uri);
  await client.connect();

  authDb = process.env.MONGO_DB ? client.db(process.env.MONGO_DB) : client.db();
  return authDb;
}
