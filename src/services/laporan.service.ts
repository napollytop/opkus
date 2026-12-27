import type { Types } from "mongoose";
import { BarangStokModel } from "../models/barang_stok";
import {
  PembayaranModel,
  type JenisPembayaran,
  type MetodePembayaran,
  type StatusPembayaran,
} from "../models/pembayaran";
import { PengeluaranModel } from "../models/pengeluaran";
import {
  TransaksiModel,
  type StatusTransaksi,
} from "../models/transaksi";
import { parseDateInput, PengeluaranError } from "./pengeluaran.service";

export class LaporanError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409,
  ) {
    super(message);
    this.name = "LaporanError";
  }
}

export type PeriodeLaporan = "harian" | "mingguan" | "bulanan" | "custom";

export type LaporanFilterInput = {
  periode?: string;
  mulai?: string;
  selesai?: string;
};

type RawPembayaran = {
  _id: Types.ObjectId | string;
  jenis: JenisPembayaran;
  metode: MetodePembayaran;
  nominal: number;
  status: StatusPembayaran;
  paid_at?: Date | string;
};

type RawTransaksiPiutang = {
  _id: Types.ObjectId | string;
  status_transaksi: StatusTransaksi;
  sisa_tagihan: Types.Decimal128 | number | string;
  nama_pelanggan_kasbon?: string;
  no_hp_kasbon?: string;
  waktu_transaksi: Date | string;
};

type RawPengeluaran = {
  _id: Types.ObjectId | string;
  tanggal: Date | string;
  kategori: string;
  nominal: number;
};

type RawBarangStok = {
  _id: Types.ObjectId | string;
  nama_barang: string;
  satuan: string;
  jumlah_stok: number;
  stok_minimum: number;
};

export type LaporanKeuanganDTO = {
  periode: {
    tipe: PeriodeLaporan;
    mulai: Date;
    selesai: Date;
  };
  pemasukan: {
    total_pemasukan: number;
    jumlah_pembayaran: number;
    pemasukan_langsung: number;
    pemasukan_pelunasan_kasbon: number;
    pemasukan_tunai: number;
    pemasukan_qris: number;
  };
  piutang_kasbon: {
    total_piutang: number;
    jumlah_transaksi: number;
    daftar: {
      id: string;
      status_transaksi: StatusTransaksi;
      sisa_tagihan: number;
      nama_pelanggan_kasbon?: string;
      no_hp_kasbon?: string;
      waktu_transaksi: Date;
    }[];
  };
  pengeluaran: {
    total_pengeluaran: number;
    jumlah_pengeluaran: number;
    per_kategori: {
      kategori: string;
      total: number;
    }[];
  };
  laba_bersih: number;
  stok: {
    total_item: number;
    jumlah_stok_minimum: number;
    item_stok_minimum: {
      id: string;
      nama_barang: string;
      satuan: string;
      jumlah_stok: number;
      stok_minimum: number;
    }[];
  };
};

const VALID_PERIODE = new Set<PeriodeLaporan>([
  "harian",
  "mingguan",
  "bulanan",
  "custom",
]);

function toNumber(value: Types.Decimal128 | number | string): number {
  return Number(value.toString());
}

function startOfUtcDay(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 0, 0, 0, 0),
  );
}

function endOfUtcDay(date: Date): Date {
  return new Date(
    Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate(),
      23,
      59,
      59,
      999,
    ),
  );
}

export function resolveDateRange(
  filters: LaporanFilterInput,
  now = new Date(),
): { tipe: PeriodeLaporan; mulai: Date; selesai: Date } {
  const hasCustomDates = Boolean(
    filters.mulai?.trim() || filters.selesai?.trim(),
  );
  const rawPeriode = filters.periode?.trim().toLowerCase();

  let tipe: PeriodeLaporan;
  if (rawPeriode) {
    if (!VALID_PERIODE.has(rawPeriode as PeriodeLaporan)) {
      throw new LaporanError(
        "periode harus harian, mingguan, bulanan, atau custom",
        400,
      );
    }
    tipe = rawPeriode as PeriodeLaporan;
  } else {
    tipe = hasCustomDates ? "custom" : "harian";
  }

  if (tipe === "custom") {
    if (!filters.mulai?.trim() || !filters.selesai?.trim()) {
      throw new LaporanError(
        "parameter mulai dan selesai wajib diisi untuk periode custom",
        400,
      );
    }
    try {
      const mulai = parseDateInput(filters.mulai, "mulai");
      const selesai = parseDateInput(filters.selesai, "selesai", {
        endOfDay: true,
      });
      if (mulai > selesai) {
        throw new LaporanError(
          "tanggal mulai tidak boleh lebih besar dari tanggal selesai",
          400,
        );
      }
      return { tipe, mulai, selesai };
    } catch (error) {
      if (error instanceof PengeluaranError) {
        throw new LaporanError(error.message, error.status);
      }
      throw error;
    }
  }

  const end = endOfUtcDay(now);
  const start = startOfUtcDay(now);

  if (tipe === "mingguan") {
    // Rolling 7 calendar days including today.
    start.setUTCDate(start.getUTCDate() - 6);
  } else if (tipe === "bulanan") {
    start.setUTCDate(1);
  }

  return { tipe, mulai: start, selesai: end };
}

export function calculateLabaBersih(
  totalPemasukan: number,
  totalPengeluaran: number,
): number {
  return totalPemasukan - totalPengeluaran;
}

export async function generateLaporanKeuangan(
  filters: LaporanFilterInput = {},
  options?: { now?: Date },
): Promise<LaporanKeuanganDTO> {
  const periode = resolveDateRange(filters, options?.now);

  const [pembayaranRows, piutangRows, pengeluaranRows, stokRows] =
    await Promise.all([
      PembayaranModel.find({
        status: "PAID",
        paid_at: { $gte: periode.mulai, $lte: periode.selesai },
      }).lean() as unknown as Promise<RawPembayaran[]>,
      TransaksiModel.find({
        status_transaksi: { $in: ["Kasbon", "Cicilan"] },
      })
        .sort({ waktu_transaksi: 1 })
        .lean() as unknown as Promise<RawTransaksiPiutang[]>,
      PengeluaranModel.find({
        tanggal: { $gte: periode.mulai, $lte: periode.selesai },
      }).lean() as unknown as Promise<RawPengeluaran[]>,
      BarangStokModel.find({})
        .sort({ nama_barang: 1 })
        .lean() as unknown as Promise<RawBarangStok[]>,
    ]);

  let total_pemasukan = 0;
  let pemasukan_langsung = 0;
  let pemasukan_pelunasan_kasbon = 0;
  let pemasukan_tunai = 0;
  let pemasukan_qris = 0;

  for (const p of pembayaranRows) {
    total_pemasukan += p.nominal;
    if (p.jenis === "LANGSUNG") {
      pemasukan_langsung += p.nominal;
    } else if (p.jenis === "PELUNASAN_KASBON") {
      pemasukan_pelunasan_kasbon += p.nominal;
    }
    if (p.metode === "TUNAI") {
      pemasukan_tunai += p.nominal;
    } else if (p.metode === "QRIS") {
      pemasukan_qris += p.nominal;
    }
  }

  const daftarPiutang = piutangRows
    .map((trx) => ({
      id: String(trx._id),
      status_transaksi: trx.status_transaksi,
      sisa_tagihan: toNumber(trx.sisa_tagihan),
      ...(trx.nama_pelanggan_kasbon !== undefined
        ? { nama_pelanggan_kasbon: trx.nama_pelanggan_kasbon }
        : {}),
      ...(trx.no_hp_kasbon !== undefined
        ? { no_hp_kasbon: trx.no_hp_kasbon }
        : {}),
      waktu_transaksi: new Date(trx.waktu_transaksi),
    }))
    .filter((trx) => trx.sisa_tagihan > 0);

  const total_piutang = daftarPiutang.reduce(
    (sum, item) => sum + item.sisa_tagihan,
    0,
  );

  const kategoriMap = new Map<string, number>();
  let total_pengeluaran = 0;
  for (const e of pengeluaranRows) {
    total_pengeluaran += e.nominal;
    kategoriMap.set(e.kategori, (kategoriMap.get(e.kategori) ?? 0) + e.nominal);
  }
  const per_kategori = [...kategoriMap.entries()]
    .map(([kategori, total]) => ({ kategori, total }))
    .sort((a, b) => b.total - a.total || a.kategori.localeCompare(b.kategori));

  const item_stok_minimum = stokRows
    .filter((item) => item.jumlah_stok <= item.stok_minimum)
    .map((item) => ({
      id: String(item._id),
      nama_barang: item.nama_barang,
      satuan: item.satuan,
      jumlah_stok: item.jumlah_stok,
      stok_minimum: item.stok_minimum,
    }));

  const laba_bersih = calculateLabaBersih(total_pemasukan, total_pengeluaran);

  return {
    periode,
    pemasukan: {
      total_pemasukan,
      jumlah_pembayaran: pembayaranRows.length,
      pemasukan_langsung,
      pemasukan_pelunasan_kasbon,
      pemasukan_tunai,
      pemasukan_qris,
    },
    piutang_kasbon: {
      total_piutang,
      jumlah_transaksi: daftarPiutang.length,
      daftar: daftarPiutang,
    },
    pengeluaran: {
      total_pengeluaran,
      jumlah_pengeluaran: pengeluaranRows.length,
      per_kategori,
    },
    laba_bersih,
    stok: {
      total_item: stokRows.length,
      jumlah_stok_minimum: item_stok_minimum.length,
      item_stok_minimum,
    },
  };
}

function csvCell(value: string | number): string {
  if (typeof value === "number") {
    return String(value);
  }
  // Neutralize CSV formula injection in spreadsheet tools.
  const neutralized = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function formatLaporanCsv(laporan: LaporanKeuanganDTO): string {
  const lines: string[] = [
    ["bagian", "keterangan", "nilai"].map(csvCell).join(","),
    ["periode", "tipe", laporan.periode.tipe].map(csvCell).join(","),
    ["periode", "mulai", laporan.periode.mulai.toISOString()].map(csvCell).join(","),
    ["periode", "selesai", laporan.periode.selesai.toISOString()].map(csvCell).join(","),
    ["pemasukan", "total_pemasukan", laporan.pemasukan.total_pemasukan]
      .map(csvCell)
      .join(","),
    ["pemasukan", "pemasukan_langsung", laporan.pemasukan.pemasukan_langsung]
      .map(csvCell)
      .join(","),
    [
      "pemasukan",
      "pemasukan_pelunasan_kasbon",
      laporan.pemasukan.pemasukan_pelunasan_kasbon,
    ]
      .map(csvCell)
      .join(","),
    ["pemasukan", "pemasukan_tunai", laporan.pemasukan.pemasukan_tunai]
      .map(csvCell)
      .join(","),
    ["pemasukan", "pemasukan_qris", laporan.pemasukan.pemasukan_qris]
      .map(csvCell)
      .join(","),
    ["pengeluaran", "total_pengeluaran", laporan.pengeluaran.total_pengeluaran]
      .map(csvCell)
      .join(","),
  ];

  for (const item of laporan.pengeluaran.per_kategori) {
    lines.push(
      ["pengeluaran_kategori", item.kategori, item.total].map(csvCell).join(","),
    );
  }

  lines.push(["laba_bersih", "laba_bersih", laporan.laba_bersih].map(csvCell).join(","));
  lines.push(
    ["piutang_kasbon", "total_piutang", laporan.piutang_kasbon.total_piutang]
      .map(csvCell)
      .join(","),
  );
  lines.push(
    ["stok", "total_item", laporan.stok.total_item].map(csvCell).join(","),
  );
  lines.push(
    ["stok", "jumlah_stok_minimum", laporan.stok.jumlah_stok_minimum]
      .map(csvCell)
      .join(","),
  );

  for (const item of laporan.stok.item_stok_minimum) {
    lines.push(
      [
        "stok_minimum",
        `${item.nama_barang} (${item.satuan})`,
        item.jumlah_stok,
      ]
        .map(csvCell)
        .join(","),
    );
  }

  return `${lines.join("\n")}\n`;
}
