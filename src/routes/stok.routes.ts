import { Hono } from "hono";
import {
  requireAuth,
  requiredRole,
  type AuthVariables,
} from "../middlewares/auth.middleware";
import {
  getDetailStok,
  getListStok,
  getListStokMinimum,
  getMutasiStok,
  patchStok,
  postMutasiStok,
  postStok,
  removeStok,
} from "../handlers/stok/stok";

const stokRoutes = new Hono<{ Variables: AuthVariables }>();

// Register /stok/minimum before /stok/:id so "minimum" is not matched as an ID.
stokRoutes.get(
  "/stok/minimum",
  requireAuth,
  requiredRole("owner", "cashier"),
  getListStokMinimum,
);
stokRoutes.get(
  "/stok",
  requireAuth,
  requiredRole("owner", "cashier"),
  getListStok,
);
stokRoutes.post(
  "/stok",
  requireAuth,
  requiredRole("owner"),
  postStok,
);
stokRoutes.get(
  "/stok/:id",
  requireAuth,
  requiredRole("owner", "cashier"),
  getDetailStok,
);
stokRoutes.patch(
  "/stok/:id",
  requireAuth,
  requiredRole("owner"),
  patchStok,
);
stokRoutes.delete(
  "/stok/:id",
  requireAuth,
  requiredRole("owner"),
  removeStok,
);
stokRoutes.get(
  "/stok/:id/mutasi",
  requireAuth,
  requiredRole("owner", "cashier"),
  getMutasiStok,
);
stokRoutes.post(
  "/stok/:id/mutasi",
  requireAuth,
  requiredRole("owner", "cashier"),
  postMutasiStok,
);

export default stokRoutes;
