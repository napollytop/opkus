import { Context } from "hono";
import mongoose from "mongoose";
import type { AuthVariables } from "../../middlewares/auth.middleware";
import { MejaModel } from "../../models/meja";
import { MenuModel } from "../../models/menu";
import {
  TransaksiModel,
  type ItemTransaksi,
} from "../../models/transaksi";
import {
  batalkanTransaksi,
  getDetailTransaksi,
  getTransaksiTerlambat,
  listTransaksi,
  TransaksiError,
} from "../../services/transaksi.service";

function handleTransaksiError(c: Context, error: unknown) {
  if (error instanceof TransaksiError) {
    return c.json({ message: error.message }, error.status);
  }
  throw error;
}

type CreateTransaksiBody = {
  nomor_meja: string;
  items: {
    kode_menu: string;
    jumlah: number;
  }[];
};

export async function transaksi(
  c: Context<{ Variables: AuthVariables }>,
) {
  const body = await c.req.json<CreateTransaksiBody>();

  if (
    !body.nomor_meja?.trim() ||
    !Array.isArray(body.items) ||
    body.items.length === 0
  ) {
    return c.json(
      { message: "nomor_meja dan items wajib diisi" },
      400,
    );
  }

  for (const item of body.items) {
    if (
      !item ||
      typeof item.kode_menu !== "string" ||
      !item.kode_menu.trim() ||
      !Number.isInteger(item.jumlah) ||
      item.jumlah < 1
    ) {
      return c.json(
        { message: "kode_menu atau jumlah item tidak valid" },
        400,
      );
    }
  }

  const meja = await MejaModel.findOne({
    nomor_meja: body.nomor_meja.trim(),
  });

  if (!meja) {
    return c.json({ message: "meja tidak ditemukan" }, 404);
  }

  if (meja.status_meja !== "kosong") {
    return c.json({ message: "meja sedang digunakan" }, 409);
  }

  const menuCodes = [
    ...new Set(body.items.map((item) => item.kode_menu.trim())),
  ];

  const menus = await MenuModel.find({
    kode_menu: { $in: menuCodes },
  });

  const menuByCode = new Map(
    menus.map((menu) => [menu.kode_menu, menu]),
  );

  if (menuCodes.some((kode) => !menuByCode.has(kode))) {
    return c.json({ message: "ada menu yang tidak ditemukan" }, 404);
  }

  if (menus.some((menu) => !menu.status_tersedia)) {
    return c.json(
      { message: "ada menu yang sedang tidak tersedia" },
      409,
    );
  }

  let total = 0;
  const items: ItemTransaksi[] = [];

  for (const item of body.items) {
    const kodeMenu = item.kode_menu.trim();
    const menu = menuByCode.get(kodeMenu);

    if (!menu) {
      return c.json({ message: "menu tidak ditemukan" }, 404);
    }

    const harga = Number(menu.harga_satuan.toString());
    const subtotal = harga * item.jumlah;

    if (
      !Number.isSafeInteger(harga) ||
      !Number.isSafeInteger(subtotal) ||
      !Number.isSafeInteger(total + subtotal)
    ) {
      return c.json({ message: "harga menu tidak valid" }, 500);
    }

    total += subtotal;

    items.push({
      id_menu: menu._id,
      nama_menu_snapshot: menu.nama_menu,
      harga_satuan_snapshot:
        mongoose.Types.Decimal128.fromString(String(harga)),
      jumlah: item.jumlah,
      subtotal: mongoose.Types.Decimal128.fromString(String(subtotal)),
    });
  }

  const transaksiBaru = await TransaksiModel.create({
    id_meja: meja._id,
    id_user: c.get("user").id,
    items,
    total_harga: mongoose.Types.Decimal128.fromString(String(total)),
    sisa_tagihan: mongoose.Types.Decimal128.fromString(String(total)),
    status_transaksi: "Belum Bayar",
    waktu_transaksi: new Date(),
  });

  const hasilUpdateMeja = await MejaModel.updateOne(
    { _id: meja._id, status_meja: "kosong" },
    {
      $set: {
        status_meja: "terisi",
        active_transaksi_id: transaksiBaru._id,
      },
    },
  );

  if (hasilUpdateMeja.modifiedCount !== 1) {
    await TransaksiModel.deleteOne({ _id: transaksiBaru._id });
    return c.json(
      { message: "meja baru saja digunakan; coba lagi" },
      409,
    );
  }

  return c.json(
    {
      message: "transaksi berhasil dibuat",
      data: transaksiBaru,
    },
    201,
  );
}

export async function getListTransaksi(
  c: Context<{ Variables: AuthVariables }>,
) {
  try {
    const data = await listTransaksi(c.req.query("status_transaksi"));
    return c.json({ message: "daftar transaksi berhasil diambil", data }, 200);
  } catch (error) {
    return handleTransaksiError(c, error);
  }
}

export async function getTransaksiById(
  c: Context<{ Variables: AuthVariables }>,
) {
  try {
    const data = await getDetailTransaksi(c.req.param("id") ?? "");
    return c.json({ message: "detail transaksi berhasil diambil", data }, 200);
  } catch (error) {
    return handleTransaksiError(c, error);
  }
}

export async function patchBatalTransaksi(
  c: Context<{ Variables: AuthVariables }>,
) {
  try {
    const data = await batalkanTransaksi(c.req.param("id") ?? "");
    return c.json({ message: "transaksi berhasil dibatalkan", data }, 200);
  } catch (error) {
    return handleTransaksiError(c, error);
  }
}

export async function getListTransaksiTerlambat(
  c: Context<{ Variables: AuthVariables }>,
) {
  try {
    const result = await getTransaksiTerlambat();
    return c.json(
      {
        message: "daftar transaksi terlambat berhasil diambil",
        ...result,
      },
      200,
    );
  } catch (error) {
    return handleTransaksiError(c, error);
  }
}