import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { getAuthDb } from "../database/db";

export type AuthInstance = ReturnType<typeof betterAuth>;
export async function createAuth() {
  const db = await getAuthDb();

  return betterAuth({
    database: mongodbAdapter(db),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      password: {
        hash: async (password) => Bun.password.hash(password),
        verify: async ({ hash, password }) =>
          await Bun.password.verify(password, hash),
      },
    },
    user: {
      additionalFields: {
        role: {
          type: "string",
          required: true,
          defaultValue: "cashier",
          input: false,
        },
      },
    },
  });
}
