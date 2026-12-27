import type { Context } from "hono";
import mongoose from "mongoose";
import { MenuModel } from "../../models/menu";

export async function deleteMenu(c: Context) {
  const id = c.req.param("id") ?? "";
  if (!mongoose.isValidObjectId(id)) {
    return c.json({ message: "ID menu tidak valid" }, 400);
  }

  try {
    const menu = await MenuModel.findByIdAndDelete(id);

    if (!menu) {
      return c.json({ message: "menu tidak ditemukan" }, 404);
    }

    return c.json({ message: "menu berhasil dihapus" }, 200);
  } catch {
    return c.json({ message: "gagal menghapus menu" }, 500);
  }
}
