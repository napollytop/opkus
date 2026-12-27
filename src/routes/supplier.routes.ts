import { Hono } from "hono";
import {
  requireAuth,
  requiredRole,
  type AuthVariables,
} from "../middlewares/auth.middleware";
import {
  getDetailSupplier,
  getListSupplier,
  patchSupplier,
  postSupplier,
  removeSupplier,
} from "../handlers/supplier/supplier";

const supplierRoutes = new Hono<{ Variables: AuthVariables }>();

supplierRoutes.get(
  "/suppliers",
  requireAuth,
  requiredRole("owner"),
  getListSupplier,
);
supplierRoutes.get(
  "/suppliers/:id",
  requireAuth,
  requiredRole("owner"),
  getDetailSupplier,
);
supplierRoutes.post(
  "/suppliers",
  requireAuth,
  requiredRole("owner"),
  postSupplier,
);
supplierRoutes.patch(
  "/suppliers/:id",
  requireAuth,
  requiredRole("owner"),
  patchSupplier,
);
supplierRoutes.delete(
  "/suppliers/:id",
  requireAuth,
  requiredRole("owner"),
  removeSupplier,
);

export default supplierRoutes;
