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

export async function postMeja(c: Context) {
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
  if (typeof body.nomor_meja !== "string" || !body.nomor_meja.trim()) {
    return c.json({ message: "nomor_meja wajib diisi" }, 400);
  }

  try {
    const meja = await MejaModel.create({
      nomor_meja: body.nomor_meja.trim(),
      status_meja: "kosong",
      active_transaksi_id: null,
    });
    return c.json(
      {
        message: "meja berhasil ditambahkan",
        data: meja,
      },
      201,
    );
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      return c.json({ message: "nomor_meja sudah digunakan" }, 409);
    }
    return c.json({ message: "gagal menambahkan meja" }, 500);
  }
}
