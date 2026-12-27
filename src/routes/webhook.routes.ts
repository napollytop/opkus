import { Hono } from "hono";
import { postMidtransWebhook } from "../handlers/transaksi/pembayaran";

const webhookRoutes = new Hono();

// Midtrans webhook must NOT use requireAuth; authenticity is enforced via SHA512 signature_key.
webhookRoutes.post("/webhooks/midtrans", postMidtransWebhook);

export default webhookRoutes;
