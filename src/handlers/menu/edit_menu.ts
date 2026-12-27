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

export async function editMenu(c: Context) {
  const id = c.req.param("id") ?? "";
  if (!mongoose.isValidObjectId(id)) {
    return c.json({ message: "ID menu tidak valid" }, 400);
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
  const updates: Record<string, unknown> = {};

  if ("kode_menu" in body) {
    if (typeof body.kode_menu !== "string" || !body.kode_menu.trim()) {
      return c.json({ message: "kode_menu harus berupa string tidak kosong" }, 400);
    }
    updates.kode_menu = body.kode_menu.trim();
  }

  if ("nama_menu" in body) {
    if (typeof body.nama_menu !== "string" || !body.nama_menu.trim()) {
      return c.json({ message: "nama_menu harus berupa string tidak kosong" }, 400);
    }
    updates.nama_menu = body.nama_menu.trim();
  }

  if ("kategori" in body) {
    if (typeof body.kategori !== "string" || !VALID_KATEGORI.has(body.kategori)) {
      return c.json({ message: "kategori harus makanan atau minuman" }, 400);
    }
    updates.kategori = body.kategori;
  }

  if ("harga_satuan" in body) {
    if (
      typeof body.harga_satuan !== "number" ||
      !Number.isFinite(body.harga_satuan) ||
      body.harga_satuan < 0
    ) {
      return c.json({ message: "harga_satuan harus berupa angka >= 0" }, 400);
    }
    updates.harga_satuan = mongoose.Types.Decimal128.fromString(
      String(body.harga_satuan),
    );
  }

  if ("status_tersedia" in body) {
    if (typeof body.status_tersedia !== "boolean") {
      return c.json({ message: "status_tersedia harus berupa boolean" }, 400);
    }
    updates.status_tersedia = body.status_tersedia;
  }

  if (Object.keys(updates).length === 0) {
    return c.json({ message: "tidak ada field menu yang valid untuk diperbarui" }, 400);
  }

  try {
    const menu = await MenuModel.findByIdAndUpdate(
      id,
      { $set: updates },
      {
        new: true,
        runValidators: true,
      },
    );

    if (!menu) {
      return c.json({ message: "menu tidak ditemukan" }, 404);
    }

    return c.json(
      {
        message: "menu berhasil diperbarui",
        data: menu,
      },
      200,
    );
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      return c.json({ message: "kode_menu sudah digunakan" }, 409);
    }
    return c.json({ message: "gagal memperbarui menu" }, 500);
  }
}
