import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { getAuthDb } from "../src/database/db";

export type AuthInstance = ReturnType<typeof betterAuth>;
export async function createAuth() {
  const db = await getAuthDb();

  return betterAuth({
    database: mongodbAdapter(db),
    emailAndPassword: {
      enabled: true,
    },
  });
}
