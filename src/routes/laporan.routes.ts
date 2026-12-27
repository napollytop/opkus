import { Hono } from "hono";
import {
  requireAuth,
  requiredRole,
  type AuthVariables,
} from "../middlewares/auth.middleware";
import {
  getExportLaporan,
  getLaporanKeuangan,
} from "../handlers/laporan/laporan";

const laporanRoutes = new Hono<{ Variables: AuthVariables }>();

laporanRoutes.get(
  "/laporan/export",
  requireAuth,
  requiredRole("owner"),
  getExportLaporan,
);
laporanRoutes.get(
  "/laporan",
  requireAuth,
  requiredRole("owner"),
  getLaporanKeuangan,
);

export default laporanRoutes;
