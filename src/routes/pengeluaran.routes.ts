import { Hono } from "hono";
import {
  requireAuth,
  requiredRole,
  type AuthVariables,
} from "../middlewares/auth.middleware";
import {
  getDetailPengeluaran,
  getListPengeluaran,
  patchPengeluaran,
  postPengeluaran,
  removePengeluaran,
} from "../handlers/pengeluaran/pengeluaran";

const pengeluaranRoutes = new Hono<{ Variables: AuthVariables }>();

pengeluaranRoutes.get(
  "/pengeluaran",
  requireAuth,
  requiredRole("owner", "cashier"),
  getListPengeluaran,
);
pengeluaranRoutes.get(
  "/pengeluaran/:id",
  requireAuth,
  requiredRole("owner", "cashier"),
  getDetailPengeluaran,
);
pengeluaranRoutes.post(
  "/pengeluaran",
  requireAuth,
  requiredRole("owner", "cashier"),
  postPengeluaran,
);
pengeluaranRoutes.patch(
  "/pengeluaran/:id",
  requireAuth,
  requiredRole("owner"),
  patchPengeluaran,
);
pengeluaranRoutes.delete(
  "/pengeluaran/:id",
  requireAuth,
  requiredRole("owner"),
  removePengeluaran,
);

export default pengeluaranRoutes;
