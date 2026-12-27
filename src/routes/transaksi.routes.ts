import { Hono } from "hono";
import { requireAuth,requiredRole, type AuthVariables } from "../middlewares/auth.middleware";
import {
  getListTransaksi,
  getListTransaksiTerlambat,
  getTransaksiById,
  patchBatalTransaksi,
  transaksi,
} from "../handlers/transaksi/transaksi";
import {
  getSyncPembayaran,
  postBayarKasbon,
  postBayarQris,
  postBayarTransaksi,
  postKasbon,
} from "../handlers/transaksi/pembayaran";

const transaksiRoutes = new Hono<{ Variables: AuthVariables }>();

transaksiRoutes.get(
  "/transaksi/terlambat",
  requireAuth,
  requiredRole("owner", "cashier"),
  getListTransaksiTerlambat,
);
transaksiRoutes.get(
  "/transaksi",
  requireAuth,
  requiredRole("owner", "cashier"),
  getListTransaksi,
);
transaksiRoutes.post(
  "/transaksi",
  requireAuth,
  requiredRole("owner", "cashier"),
  transaksi,
);
transaksiRoutes.get(
  "/transaksi/:id",
  requireAuth,
  requiredRole("owner", "cashier"),
  getTransaksiById,
);
transaksiRoutes.patch(
  "/transaksi/:id/batal",
  requireAuth,
  requiredRole("owner"),
  patchBatalTransaksi,
);
transaksiRoutes.post(
  "/transaksi/:id/bayar",
  requireAuth,
  requiredRole("owner", "cashier"),
  postBayarTransaksi,
);
transaksiRoutes.post(
  "/transaksi/:id/bayar/qris",
  requireAuth,
  requiredRole("owner", "cashier"),
  postBayarQris,
);
transaksiRoutes.get(
  "/pembayaran/:id/sync",
  requireAuth,
  requiredRole("owner", "cashier"),
  getSyncPembayaran,
);
transaksiRoutes.post(
  "/transaksi/:id/kasbon",
  requireAuth,
  requiredRole("owner", "cashier"),
  postKasbon,
);
transaksiRoutes.post(
  "/transaksi/:id/kasbon/bayar",
  requireAuth,
  requiredRole("owner", "cashier"),
  postBayarKasbon,
);

export default transaksiRoutes;