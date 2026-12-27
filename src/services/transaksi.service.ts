import mongoose, { Types } from "mongoose";
import { MejaModel } from "../models/meja";
import {
  PembayaranModel,
  type JenisPembayaran,
  type MetodePembayaran,
  type StatusPembayaran,
} from "../models/pembayaran";
import {
  TransaksiModel,
  type StatusTransaksi,
} from "../models/transaksi";

export class TransaksiError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409,
  ) {
    super(message);
    this.name = "TransaksiError";
  }
}

export const VALID_STATUS_TRANSAKSI: readonly StatusTransaksi[] = [
  "Dipesan",
  "Belum Bayar",
  "Kasbon",
  "Cicilan",
  "Lunas",
  "Selesai",
  "Dibatalkan",
];

export const DEFAULT_OVERDUE_THRESHOLD_MINUTES = 30;

type PopulatedMeja = {
  _id: Types.ObjectId | string;
  nomor_meja?: string;
  status_meja?: string;
  active_transaksi_id?: Types.ObjectId | string | null;
};

type RawItem = {
  id_menu: Types.ObjectId | string;
  nama_menu_snapshot: string;
  harga_satuan_snapshot: Types.Decimal128 | number | string;
  jumlah: number;
  subtotal: Types.Decimal128 | number | string;
};

type RawTransaksi = {
  _id: Types.ObjectId | string;
  id_meja: Types.ObjectId | string | PopulatedMeja | null;
  id_user: string;
  items: RawItem[];
  total_harga: Types.Decimal128 | number | string;
  sisa_tagihan: Types.Decimal128 | number | string;
  status_transaksi: StatusTransaksi;
  nama_pelanggan_kasbon?: string;
  no_hp_kasbon?: string;
  waktu_transaksi: Date | string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
};

type RawPembayaran = {
  _id: Types.ObjectId | string;
  id_transaksi: Types.ObjectId | string;
  id_user: string;
  jenis: JenisPembayaran;
  metode: MetodePembayaran;
  provider: string;
  nominal: number;
  uang_diterima?: number;
  kembalian?: number;
  status: StatusPembayaran;
  paid_at?: Date | string;
  createdAt?: Date | string;
};

export type TransaksiSummary = {
  id: string;
  meja: {
    id: string;
    nomor_meja: string | null;
    status_meja: string | null;
  } | null;
  id_user: string;
  jumlah_item: number;
  total_harga: number;
  sisa_tagihan: number;
  status_transaksi: StatusTransaksi;
  nama_pelanggan_kasbon?: string;
  no_hp_kasbon?: string;
  waktu_transaksi: Date;
  createdAt?: Date;
  updatedAt?: Date;
};

export type TransaksiOverdueItem = TransaksiSummary & {
  durasi_terlambat_menit: number;
};

export type TransaksiDetail = Omit<TransaksiSummary, "jumlah_item"> & {
  meja: {
    id: string;
    nomor_meja: string | null;
    status_meja: string | null;
    active_transaksi_id: string | null;
  } | null;
  items: {
    id_menu: string;
    nama_menu_snapshot: string;
    harga_satuan_snapshot: number;
    jumlah: number;
    subtotal: number;
  }[];
  riwayat_pembayaran: {
    id: string;
    id_user: string;
    jenis: JenisPembayaran;
    metode: MetodePembayaran;
    provider: string;
    nominal: number;
    uang_diterima?: number;
    kembalian?: number;
    status: StatusPembayaran;
    paid_at?: Date;
    createdAt?: Date;
  }[];
};

function toNumber(value: Types.Decimal128 | number | string): number {
  return Number(value.toString());
}

function isPopulatedMeja(value: RawTransaksi["id_meja"]): value is PopulatedMeja {
  return (
    value !== null &&
    typeof value === "object" &&
    "nomor_meja" in value
  );
}

function mapMejaSummary(meja: RawTransaksi["id_meja"]): TransaksiSummary["meja"] {
  if (!meja) return null;
  if (isPopulatedMeja(meja)) {
    return {
      id: String(meja._id),
      nomor_meja: meja.nomor_meja ?? null,
      status_meja: meja.status_meja ?? null,
    };
  }
  return {
    id: String(meja),
    nomor_meja: null,
    status_meja: null,
  };
}

function mapMejaDetail(meja: RawTransaksi["id_meja"]): TransaksiDetail["meja"] {
  if (!meja) return null;
  if (isPopulatedMeja(meja)) {
    return {
      id: String(meja._id),
      nomor_meja: meja.nomor_meja ?? null,
      status_meja: meja.status_meja ?? null,
      active_transaksi_id: meja.active_transaksi_id
        ? String(meja.active_transaksi_id)
        : null,
    };
  }
  return {
    id: String(meja),
    nomor_meja: null,
    status_meja: null,
    active_transaksi_id: null,
  };
}

function toSummary(row: RawTransaksi): TransaksiSummary {
  const jumlahItem = Array.isArray(row.items)
    ? row.items.reduce((sum, item) => sum + item.jumlah, 0)
    : 0;

  return {
    id: String(row._id),
    meja: mapMejaSummary(row.id_meja),
    id_user: row.id_user,
    jumlah_item: jumlahItem,
    total_harga: toNumber(row.total_harga),
    sisa_tagihan: toNumber(row.sisa_tagihan),
    status_transaksi: row.status_transaksi,
    ...(row.nama_pelanggan_kasbon !== undefined
      ? { nama_pelanggan_kasbon: row.nama_pelanggan_kasbon }
      : {}),
    ...(row.no_hp_kasbon !== undefined
      ? { no_hp_kasbon: row.no_hp_kasbon }
      : {}),
    waktu_transaksi: new Date(row.waktu_transaksi),
    ...(row.createdAt ? { createdAt: new Date(row.createdAt) } : {}),
    ...(row.updatedAt ? { updatedAt: new Date(row.updatedAt) } : {}),
  };
}

function toDetail(
  row: RawTransaksi,
  pembayaranRows: RawPembayaran[],
): TransaksiDetail {
  return {
    id: String(row._id),
    meja: mapMejaDetail(row.id_meja),
    id_user: row.id_user,
    items: (row.items ?? []).map((item) => ({
      id_menu: String(item.id_menu),
      nama_menu_snapshot: item.nama_menu_snapshot,
      harga_satuan_snapshot: toNumber(item.harga_satuan_snapshot),
      jumlah: item.jumlah,
      subtotal: toNumber(item.subtotal),
    })),
    total_harga: toNumber(row.total_harga),
    sisa_tagihan: toNumber(row.sisa_tagihan),
    status_transaksi: row.status_transaksi,
    ...(row.nama_pelanggan_kasbon !== undefined
      ? { nama_pelanggan_kasbon: row.nama_pelanggan_kasbon }
      : {}),
    ...(row.no_hp_kasbon !== undefined
      ? { no_hp_kasbon: row.no_hp_kasbon }
      : {}),
    waktu_transaksi: new Date(row.waktu_transaksi),
    riwayat_pembayaran: pembayaranRows.map((p) => ({
      id: String(p._id),
      id_user: p.id_user,
      jenis: p.jenis,
      metode: p.metode,
      provider: p.provider,
      nominal: p.nominal,
      ...(p.uang_diterima !== undefined
        ? { uang_diterima: p.uang_diterima }
        : {}),
      ...(p.kembalian !== undefined ? { kembalian: p.kembalian } : {}),
      status: p.status,
      ...(p.paid_at ? { paid_at: new Date(p.paid_at) } : {}),
      ...(p.createdAt ? { createdAt: new Date(p.createdAt) } : {}),
    })),
    ...(row.createdAt ? { createdAt: new Date(row.createdAt) } : {}),
    ...(row.updatedAt ? { updatedAt: new Date(row.updatedAt) } : {}),
  };
}

export function assertValidTransaksiId(transaksiId: string): void {
  if (!mongoose.isValidObjectId(transaksiId)) {
    throw new TransaksiError("ID transaksi tidak valid", 400);
  }
}

export function parseStatusFilter(raw?: string): StatusTransaksi | undefined {
  if (raw === undefined || raw.trim() === "") {
    return undefined;
  }

  const trimmed = raw.trim();
  if (!VALID_STATUS_TRANSAKSI.includes(trimmed as StatusTransaksi)) {
    throw new TransaksiError("status_transaksi tidak valid", 400);
  }

  return trimmed as StatusTransaksi;
}

export function getOverdueThresholdMinutes(raw?: string): number {
  const value = (raw ?? process.env.OVERDUE_THRESHOLD_MINUTES)?.trim();
  if (!value) {
    return DEFAULT_OVERDUE_THRESHOLD_MINUTES;
  }

  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    return DEFAULT_OVERDUE_THRESHOLD_MINUTES;
  }

  return parsed;
}

export async function listTransaksi(
  statusFilter?: string,
): Promise<TransaksiSummary[]> {
  const status = parseStatusFilter(statusFilter);
  const query = status ? { status_transaksi: status } : {};

  const rows = (await TransaksiModel.find(query)
    .populate("id_meja", "nomor_meja status_meja active_transaksi_id")
    .sort({ waktu_transaksi: -1 })
    .lean()) as unknown as RawTransaksi[];

  return rows.map(toSummary);
}

export async function getDetailTransaksi(
  transaksiId: string,
): Promise<TransaksiDetail> {
  assertValidTransaksiId(transaksiId);

  const row = (await TransaksiModel.findById(transaksiId)
    .populate("id_meja", "nomor_meja status_meja active_transaksi_id")
    .lean()) as unknown as RawTransaksi | null;

  if (!row) {
    throw new TransaksiError("transaksi tidak ditemukan", 404);
  }

  const pembayaranRows = (await PembayaranModel.find({
    id_transaksi: row._id,
  })
    .sort({ createdAt: 1 })
    .lean()) as unknown as RawPembayaran[];

  return toDetail(row, pembayaranRows);
}

export async function batalkanTransaksi(transaksiId: string) {
  assertValidTransaksiId(transaksiId);

  const transaksi = (await TransaksiModel.findById(
    transaksiId,
  ).lean()) as unknown as RawTransaksi | null;

  if (!transaksi) {
    throw new TransaksiError("transaksi tidak ditemukan", 404);
  }

  if (transaksi.status_transaksi === "Dibatalkan") {
    throw new TransaksiError("transaksi sudah dibatalkan", 409);
  }

  if (
    transaksi.status_transaksi === "Selesai" ||
    transaksi.status_transaksi === "Lunas"
  ) {
    throw new TransaksiError(
      "transaksi yang sudah selesai tidak dapat dibatalkan",
      409,
    );
  }

  const pembayaranAktif = await PembayaranModel.findOne({
    id_transaksi: transaksi._id,
    status: { $in: ["PAID", "PENDING"] },
  }).lean();

  if (pembayaranAktif) {
    throw new TransaksiError(
      "transaksi tidak dapat dibatalkan karena masih memiliki pembayaran PAID atau PENDING aktif",
      409,
    );
  }

  const transaksiDibatalkan = (await TransaksiModel.findOneAndUpdate(
    {
      _id: transaksi._id,
      status_transaksi: transaksi.status_transaksi,
    },
    {
      $set: { status_transaksi: "Dibatalkan" },
    },
    { new: true, runValidators: true },
  )
    .populate("id_meja", "nomor_meja status_meja active_transaksi_id")
    .lean()) as unknown as RawTransaksi | null;

  if (!transaksiDibatalkan) {
    throw new TransaksiError(
      "transaksi berubah atau tidak dapat dibatalkan; silakan coba lagi",
      409,
    );
  }

  // Re-check for race conditions with concurrent payment writes without requiring a replica set.
  const pembayaranBersamaan = await PembayaranModel.findOne({
    id_transaksi: transaksi._id,
    status: { $in: ["PAID", "PENDING"] },
  }).lean();

  if (pembayaranBersamaan) {
    await TransaksiModel.updateOne(
      { _id: transaksi._id, status_transaksi: "Dibatalkan" },
      { $set: { status_transaksi: transaksi.status_transaksi } },
    );
    throw new TransaksiError(
      "transaksi tidak dapat dibatalkan karena masih memiliki pembayaran PAID atau PENDING aktif",
      409,
    );
  }

  const hasilMeja = await MejaModel.updateOne(
    {
      _id: transaksi.id_meja,
      active_transaksi_id: transaksi._id,
    },
    {
      $set: {
        status_meja: "kosong",
        active_transaksi_id: null,
      },
    },
  );

  return {
    transaksi: toSummary(transaksiDibatalkan),
    meja_dikosongkan: hasilMeja.modifiedCount === 1,
  };
}

export async function getTransaksiTerlambat(options?: {
  now?: Date;
  thresholdMinutes?: number;
}): Promise<{
  threshold_menit: number;
  batas_waktu: Date;
  data: TransaksiOverdueItem[];
}> {
  const now = options?.now ?? new Date();
  const thresholdMinutes =
    options?.thresholdMinutes ?? getOverdueThresholdMinutes();
  const batasWaktu = new Date(now.getTime() - thresholdMinutes * 60_000);

  const rows = (await TransaksiModel.find({
    status_transaksi: "Belum Bayar",
    waktu_transaksi: { $lt: batasWaktu },
  })
    .populate("id_meja", "nomor_meja status_meja active_transaksi_id")
    .sort({ waktu_transaksi: 1 })
    .lean()) as unknown as RawTransaksi[];

  const data: TransaksiOverdueItem[] = rows.map((row) => {
    const waktuMs = new Date(row.waktu_transaksi).getTime();
    return {
      ...toSummary(row),
      durasi_terlambat_menit: Math.max(
        0,
        Math.floor((now.getTime() - waktuMs) / 60_000),
      ),
    };
  });

  return {
    threshold_menit: thresholdMinutes,
    batas_waktu: batasWaktu,
    data,
  };
}
