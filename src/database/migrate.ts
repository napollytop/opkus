import { ObjectId } from "mongodb";
import { getAuthDb } from "./db";

async function migrateUsers() {
  const db = await getAuthDb();

  // Bersihkan data testing lama di koleksi Better Auth
  await db.collection("user").deleteMany({});
  await db.collection("account").deleteMany({});
  await db.collection("session").deleteMany({});

  // Ambil dua user dari koleksi lama 'users'
  const legacyUsers = await db
    .collection("users")
    .find({ Email: { $in: ["owner@warkus.com", "kasir@warkus.com"] } })
    .toArray();

  for (const legacy of legacyUsers) {
    const email = String(legacy.Email).trim().toLowerCase();
    const userId = new ObjectId();
    const now = legacy.createdAt ? new Date(legacy.createdAt) : new Date();

    // 1. Masukkan ke koleksi 'user' Better Auth
    await db.collection("user").insertOne({
      _id: userId,
      name: legacy.Name,
      email,
      emailVerified: true,
      role: legacy.Role, // "owner" atau "cashier"
      createdAt: now,
      updatedAt: new Date(),
    });

    // 2. Masukkan kredensial ke koleksi 'account' Better Auth
    await db.collection("account").insertOne({
      _id: new ObjectId(),
      userId,
      accountId: userId.toString(),
      providerId: "credential",
      password: legacy.Password, // hash $argon2id$ dari koleksi users
      createdAt: now,
      updatedAt: new Date(),
    });

    console.log(`Migrasi berhasil: ${email} (role: ${legacy.Role})`);
  }

  process.exit(0);
}

migrateUsers().catch((err) => {
  console.error("Gagal migrasi:", err);
  process.exit(1);
});
