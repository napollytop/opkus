import { Hono } from "hono";
import { cors } from "hono/cors";
import { ConnectDB } from "./database/db";
import authRoute from "./routes/auth.route";
import orderRoutes from "./routes/order.routes";
import mejaRoutes from "./routes/meja.routes";
import transaksiRoutes from "./routes/transaksi.routes";
import supplierRoutes from "./routes/supplier.routes";
import stokRoutes from "./routes/stok.routes";
import pengeluaranRoutes from "./routes/pengeluaran.routes";
import laporanRoutes from "./routes/laporan.routes";
import webhookRoutes from "./routes/webhook.routes";

const app = new Hono();
await ConnectDB();

app.use(
  "*",
  cors({
    origin: process.env.CORS_ORIGIN || "*",
    credentials: Boolean(process.env.CORS_ORIGIN),
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
  }),
);

app.route("/api", authRoute);
app.route("/api", webhookRoutes);
app.route("/api/v1/", transaksiRoutes);
app.route("/api/v1/", supplierRoutes);
app.route("/api/v1/", stokRoutes);
app.route("/api/v1/", pengeluaranRoutes);
app.route("/api/v1/", laporanRoutes);
app.route("/api/v2/", orderRoutes);
app.route("/api/v3/", mejaRoutes);

app.get("/", (c) => {
  return c.json({
    ok: "hihu",
  });
});

app.notFound((c) => {
  return c.json(
    {
      message: "endpoint tidak ditemukan",
    },
    404,
  );
});

app.onError((err, c) => {
  console.error("Unhandled server error:", err);
  return c.json(
    {
      message: "terjadi kesalahan pada server",
    },
    500,
  );
});

const port = Number(process.env.APP_PORT) || 3000;
console.log(`server berjalan pada http://localhost:${port}`);

export default {
  port,
  fetch: app.fetch,
};
