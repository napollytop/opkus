import type { Context } from "hono";
import { MejaModel } from "../../models/meja";

export async function deleteMeja(c: Context) {
  const nomorMeja = (c.req.param("nomor_meja") ?? "").trim();
  if (!nomorMeja) {
    return c.json({ message: "nomor_meja wajib diisi" }, 400);
  }

  try {
    const existing = await MejaModel.findOne({ nomor_meja: nomorMeja }).lean();
    if (!existing) {
      return c.json({ message: "meja tidak ditemukan" }, 404);
    }

    if (existing.status_meja !== "kosong") {
      return c.json(
        { message: "meja sedang terisi, tidak dapat dihapus" },
        409,
      );
    }

    const deleted = await MejaModel.findOneAndDelete({
      nomor_meja: nomorMeja,
      status_meja: "kosong",
    });

    if (!deleted) {
      const stillExists = await MejaModel.findOne({
        nomor_meja: nomorMeja,
      }).lean();
      if (stillExists) {
        return c.json(
          { message: "meja sedang terisi, tidak dapat dihapus" },
          409,
        );
      }
      return c.json({ message: "meja tidak ditemukan" }, 404);
    }

    return c.json({ message: "meja berhasil dihapus" }, 200);
  } catch {
    return c.json({ message: "gagal menghapus meja" }, 500);
  }
}
