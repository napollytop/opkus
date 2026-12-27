import type { Context } from "hono";
import { MejaModel } from "../../models/meja";

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === 11000
  );
}

export async function editMeja(c: Context) {
  const nomorMeja = (c.req.param("nomor_meja") ?? "").trim();
  if (!nomorMeja) {
    return c.json({ message: "nomor_meja wajib diisi" }, 400);
  }

  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ message: "body harus berupa JSON yang valid" }, 400);
  }

  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return c.json({ message: "body request harus berupa object JSON" }, 400);
  }

  const body = rawBody as Record<string, unknown>;
  if ("status_meja" in body || "active_transaksi_id" in body) {
    return c.json(
      {
        message:
          "status_meja dan active_transaksi_id tidak dapat diubah melalui endpoint ini",
      },
      400,
    );
  }

  if (typeof body.nomor_meja !== "string" || !body.nomor_meja.trim()) {
    return c.json({ message: "nomor_meja harus berupa string tidak kosong" }, 400);
  }

  const newNomorMeja = body.nomor_meja.trim();

  try {
    const meja = await MejaModel.findOneAndUpdate(
      { nomor_meja: nomorMeja },
      { $set: { nomor_meja: newNomorMeja } },
      {
        new: true,
        runValidators: true,
      },
    );

    if (!meja) {
      return c.json({ message: "meja tidak ditemukan" }, 404);
    }

    return c.json({ message: "meja berhasil diedit", data: meja }, 200);
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      return c.json({ message: "nomor_meja sudah digunakan" }, 409);
    }
    return c.json({ message: "meja gagal diedit" }, 500);
  }
}
