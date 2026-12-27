import type { Context } from "hono";
import mongoose from "mongoose";
import { MenuModel } from "../../models/menu";

const VALID_KATEGORI = new Set(["makanan", "minuman"]);

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === 11000
  );
}

export async function postMenu(c: Context) {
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
  if (typeof body.kode_menu !== "string" || !body.kode_menu.trim()) {
    return c.json({ message: "kode_menu wajib diisi" }, 400);
  }
  if (typeof body.nama_menu !== "string" || !body.nama_menu.trim()) {
    return c.json({ message: "nama_menu wajib diisi" }, 400);
  }
  if (typeof body.kategori !== "string" || !VALID_KATEGORI.has(body.kategori)) {
    return c.json({ message: "kategori harus makanan atau minuman" }, 400);
  }
  if (
    typeof body.harga_satuan !== "number" ||
    !Number.isFinite(body.harga_satuan) ||
    body.harga_satuan < 0
  ) {
    return c.json(
      { message: "harga_satuan harus berupa angka >= 0" },
      400,
    );
  }
  if (
    body.status_tersedia !== undefined &&
    typeof body.status_tersedia !== "boolean"
  ) {
    return c.json({ message: "status_tersedia harus berupa boolean" }, 400);
  }

  try {
    const menu = await MenuModel.create({
      kode_menu: body.kode_menu.trim(),
      nama_menu: body.nama_menu.trim(),
      kategori: body.kategori,
      harga_satuan: mongoose.Types.Decimal128.fromString(
        String(body.harga_satuan),
      ),
      status_tersedia: body.status_tersedia ?? true,
    });
    return c.json(
      {
        message: "penambahan menu berhasil",
        data: menu,
      },
      201,
    );
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      return c.json({ message: "kode_menu sudah digunakan" }, 409);
    }
    return c.json({ message: "gagal menambahkan menu" }, 500);
  }
}
