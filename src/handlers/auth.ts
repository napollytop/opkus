import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { getAuthDb } from "../database/db";
import { admin, bearer, jwt } from "better-auth/plugins";

async function initAuth() {
  const db = await getAuthDb();
  const jwtIssuer = process.env.JWT_ISSUER || process.env.BETTER_AUTH_URL || "opkus";
  const jwtAudience = process.env.JWT_AUDIENCE || process.env.BETTER_AUTH_URL || "opkus";
  const jwtExpiration = process.env.JWT_EXPIRES_IN || "1d";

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
    plugins: [
      admin(),
      bearer(),
      jwt({
        jwt: {
          issuer: jwtIssuer,
          audience: jwtAudience,
          expirationTime: jwtExpiration,
          definePayload: ({ user, session }) => ({
            id: user.id,
            email: user.email,
            name: user.name,
            role: user.role,
            staffRole: user.staffRole,
            sid: session.id,
          }),
        },
      }),
    ],
    user: {
      additionalFields: {
        staffRole: {
          type: "string",
          required: true,
          defaultValue: "cashier",
          input: false,
        },
      },
    },
  });
}

export type AuthInstance = Awaited<ReturnType<typeof initAuth>>;

let authInstance: AuthInstance | null = null;
let authPromise: Promise<AuthInstance> | null = null;

export async function createAuth(): Promise<AuthInstance> {
  if (authInstance) return authInstance;
  if (!authPromise) {
    authPromise = initAuth()
      .then((instance) => {
        authInstance = instance;
        return instance;
      })
      .catch((err) => {
        authPromise = null;
        throw err;
      });
  }
  return authPromise;
}
