import { Hono } from "hono";
import {
  requireAuth,
  requiredRole,
  type AuthVariables,
} from "../middlewares/auth.middleware";
import { signInHandler } from "../handlers/sign-in";
import { logoutHandler } from "../handlers/logout";
import { createKasir, deleteKasir, editKasir, getKasir } from "../handlers/set-kasir";
import { createAuth } from "../handlers/auth";

const authRoute = new Hono<{ Variables: AuthVariables }>();

authRoute.post("/login", signInHandler);
authRoute.post("/logout", requireAuth, logoutHandler);
authRoute.get("/me", requireAuth, (c) => c.json({ user: c.get("user") }, 200));
authRoute.get("/jwks", async (c) => {
  const auth = await createAuth();
  const jwks = await auth.api.getJwks();
  return c.json(jwks, 200);
});
authRoute.get("/get-kasir", requireAuth, requiredRole("owner"), getKasir);
authRoute.post("/tambah-kasir", requireAuth, requiredRole("owner"), createKasir);
authRoute.delete("/hapus-kasir/:userId", requireAuth, requiredRole("owner"), deleteKasir);
authRoute.patch("/edit-kasir/:userId", requireAuth, requiredRole("owner"), editKasir);

export default authRoute;