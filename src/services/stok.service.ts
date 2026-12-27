import mongoose, { Types } from "mongoose";
import { BarangStokModel } from "../models/barang_stok";
import {
  MutasiStokModel,
  type JenisMutasiStok,
} from "../models/mutasi_stok";
import { SupplierModel } from "../models/supplier";

export class StokError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409,
  ) {
    super(message);
    this.name = "StokError";
  }
}

type PopulatedSupplier = {
  _id: Types.ObjectId | string;
  nama_supplier?: string;
  kategori_barang?: string;
  kecamatan?: string;
};

type RawBarangStok = {
  _id: Types.ObjectId | string;
  id_supplier: Types.ObjectId | string | PopulatedSupplier | null;
  nama_barang: string;
  satuan: string;
  jumlah_stok: number;
  stok_minimum: number;
  createdAt?: Date | string;
  updatedAt?: Date | string;
};

type RawMutasiStok = {
  _id: Types.ObjectId | string;
  id_barang: Types.ObjectId | string;
  id_user: string;
  jenis: JenisMutasiStok;
  qty: number;
  stok_sebelum: number;
  stok_sesudah: number;
  keterangan?: string;
  createdAt?: Date | string;
};

export type BarangStokDTO = {
  id: string;
  supplier: {
    id: string;
    nama_supplier: string | null;
    kategori_barang: string | null;
    kecamatan: string | null;
  } | null;
  nama_barang: string;
  satuan: string;
  jumlah_stok: number;
  stok_minimum: number;
  is_stok_minimum: boolean;
  createdAt?: Date;
  updatedAt?: Date;
};

export type MutasiStokDTO = {
  id: string;
  id_barang: string;
  id_user: string;
  jenis: JenisMutasiStok;
  qty: number;
  stok_sebelum: number;
  stok_sesudah: number;
  keterangan?: string;
  createdAt?: Date;
};

export type BarangStokDetailDTO = BarangStokDTO & {
  riwayat_mutasi: MutasiStokDTO[];
};

const VALID_JENIS_MUTASI = new Set<JenisMutasiStok>(["MASUK", "KELUAR"]);
// Never expose supplier no_kontak on stok endpoints (UU PDP).
const SUPPLIER_PUBLIC_FIELDS = "nama_supplier kategori_barang kecamatan";

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isPopulatedSupplier(
  value: RawBarangStok["id_supplier"],
): value is PopulatedSupplier {
  return (
    value !== null &&
    typeof value === "object" &&
    "nama_supplier" in value
  );
}

export function isStokMinimum(jumlahStok: number, stokMinimum: number): boolean {
  return jumlahStok <= stokMinimum;
}

function toBarangDTO(row: RawBarangStok): BarangStokDTO {
  let supplier: BarangStokDTO["supplier"] = null;
  if (row.id_supplier) {
    if (isPopulatedSupplier(row.id_supplier)) {
      supplier = {
        id: String(row.id_supplier._id),
        nama_supplier: row.id_supplier.nama_supplier ?? null,
        kategori_barang: row.id_supplier.kategori_barang ?? null,
        kecamatan: row.id_supplier.kecamatan ?? null,
      };
    } else {
      supplier = {
        id: String(row.id_supplier),
        nama_supplier: null,
        kategori_barang: null,
        kecamatan: null,
      };
    }
  }

  return {
    id: String(row._id),
    supplier,
    nama_barang: row.nama_barang,
    satuan: row.satuan,
    jumlah_stok: row.jumlah_stok,
    stok_minimum: row.stok_minimum,
    is_stok_minimum: isStokMinimum(row.jumlah_stok, row.stok_minimum),
    ...(row.createdAt ? { createdAt: new Date(row.createdAt) } : {}),
    ...(row.updatedAt ? { updatedAt: new Date(row.updatedAt) } : {}),
  };
}

function toMutasiDTO(row: RawMutasiStok): MutasiStokDTO {
  return {
    id: String(row._id),
    id_barang: String(row.id_barang),
    id_user: row.id_user,
    jenis: row.jenis,
    qty: row.qty,
    stok_sebelum: row.stok_sebelum,
    stok_sesudah: row.stok_sesudah,
    ...(row.keterangan !== undefined ? { keterangan: row.keterangan } : {}),
    ...(row.createdAt ? { createdAt: new Date(row.createdAt) } : {}),
  };
}

function validateNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new StokError(`${field} wajib diisi`, 400);
  }
  return value.trim();
}

function validateNonNegativeInt(value: unknown, field: string): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 0
  ) {
    throw new StokError(`${field} harus berupa bilangan bulat >= 0`, 400);
  }
  return value;
}

function validatePositiveInt(value: unknown, field: string): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value <= 0
  ) {
    throw new StokError(`${field} harus berupa bilangan bulat lebih dari 0`, 400);
  }
  return value;
}

export function assertValidStokId(id: string, label = "barang stok"): void {
  if (!mongoose.isValidObjectId(id)) {
    throw new StokError(`ID ${label} tidak valid`, 400);
  }
}

export function validateBarangStokCreate(input: Record<string, unknown>) {
  const idSupplier = validateNonEmptyString(input.id_supplier, "id_supplier");
  assertValidStokId(idSupplier, "supplier");

  return {
    id_supplier: new Types.ObjectId(idSupplier),
    nama_barang: validateNonEmptyString(input.nama_barang, "nama_barang"),
    satuan: validateNonEmptyString(input.satuan, "satuan"),
    jumlah_stok:
      input.jumlah_stok === undefined
        ? 0
        : validateNonNegativeInt(input.jumlah_stok, "jumlah_stok"),
    stok_minimum:
      input.stok_minimum === undefined
        ? 0
        : validateNonNegativeInt(input.stok_minimum, "stok_minimum"),
  };
}

export function validateBarangStokUpdate(input: Record<string, unknown>) {
  if ("jumlah_stok" in input) {
    throw new StokError(
      "jumlah_stok tidak dapat diubah langsung; gunakan endpoint mutasi stok",
      400,
    );
  }

  const updates: Record<string, unknown> = {};

  if ("id_supplier" in input) {
    const idSupplier = validateNonEmptyString(input.id_supplier, "id_supplier");
    assertValidStokId(idSupplier, "supplier");
    updates.id_supplier = new Types.ObjectId(idSupplier);
  }

  if ("nama_barang" in input) {
    updates.nama_barang = validateNonEmptyString(
      input.nama_barang,
      "nama_barang",
    );
  }

  if ("satuan" in input) {
    updates.satuan = validateNonEmptyString(input.satuan, "satuan");
  }

  if ("stok_minimum" in input) {
    updates.stok_minimum = validateNonNegativeInt(
      input.stok_minimum,
      "stok_minimum",
    );
  }

  if (Object.keys(updates).length === 0) {
    throw new StokError(
      "tidak ada field barang stok yang valid untuk diperbarui",
      400,
    );
  }

  return updates;
}

export function validateMutasiInput(input: Record<string, unknown>): {
  jenis: JenisMutasiStok;
  qty: number;
  keterangan?: string;
} {
  if (
    typeof input.jenis !== "string" ||
    !VALID_JENIS_MUTASI.has(input.jenis as JenisMutasiStok)
  ) {
    throw new StokError("jenis mutasi harus MASUK atau KELUAR", 400);
  }

  const qty = validatePositiveInt(input.qty, "qty");

  let keterangan: string | undefined;
  if (input.keterangan !== undefined) {
    if (typeof input.keterangan !== "string") {
      throw new StokError("keterangan harus berupa string", 400);
    }
    const trimmed = input.keterangan.trim();
    if (trimmed) {
      keterangan = trimmed;
    }
  }

  return {
    jenis: input.jenis as JenisMutasiStok,
    qty,
    ...(keterangan !== undefined ? { keterangan } : {}),
  };
}

async function ensureSupplierExists(supplierId: Types.ObjectId): Promise<void> {
  const supplier = await SupplierModel.findById(supplierId).lean();
  if (!supplier) {
    throw new StokError("supplier tidak ditemukan", 404);
  }
}

export async function listBarangStok(filters?: {
  id_supplier?: string;
  q?: string;
  stok_minimum?: string;
}): Promise<BarangStokDTO[]> {
  const query: Record<string, unknown> = {};

  if (filters?.id_supplier?.trim()) {
    const supId = filters.id_supplier.trim();
    assertValidStokId(supId, "supplier");
    query.id_supplier = new Types.ObjectId(supId);
  }

  if (filters?.q?.trim()) {
    query.nama_barang = new RegExp(escapeRegex(filters.q.trim()), "i");
  }

  if (filters?.stok_minimum === "true") {
    query.$expr = { $lte: ["$jumlah_stok", "$stok_minimum"] };
  }

  const rows = (await BarangStokModel.find(query)
    .populate("id_supplier", SUPPLIER_PUBLIC_FIELDS)
    .sort({ nama_barang: 1 })
    .lean()) as unknown as RawBarangStok[];

  return rows.map(toBarangDTO);
}

export async function listStokMinimum(): Promise<BarangStokDTO[]> {
  return listBarangStok({ stok_minimum: "true" });
}

export async function getBarangStokById(
  id: string,
): Promise<BarangStokDetailDTO> {
  assertValidStokId(id);

  const row = (await BarangStokModel.findById(id)
    .populate("id_supplier", SUPPLIER_PUBLIC_FIELDS)
    .lean()) as unknown as RawBarangStok | null;

  if (!row) {
    throw new StokError("barang stok tidak ditemukan", 404);
  }

  const mutasiRows = (await MutasiStokModel.find({ id_barang: row._id })
    .sort({ createdAt: -1 })
    .lean()) as unknown as RawMutasiStok[];

  return {
    ...toBarangDTO(row),
    riwayat_mutasi: mutasiRows.map(toMutasiDTO),
  };
}

export async function createBarangStok(
  input: Record<string, unknown>,
): Promise<BarangStokDTO> {
  const data = validateBarangStokCreate(input);
  await ensureSupplierExists(data.id_supplier);

  const created = await BarangStokModel.create(data);
  const populated = (await BarangStokModel.findById(created._id)
    .populate("id_supplier", SUPPLIER_PUBLIC_FIELDS)
    .lean()) as unknown as RawBarangStok | null;

  return toBarangDTO(populated ?? (created as unknown as RawBarangStok));
}

export async function updateBarangStok(
  id: string,
  input: Record<string, unknown>,
): Promise<BarangStokDTO> {
  assertValidStokId(id);
  const updates = validateBarangStokUpdate(input);

  if (updates.id_supplier instanceof Types.ObjectId) {
    await ensureSupplierExists(updates.id_supplier);
  }

  const updated = (await BarangStokModel.findByIdAndUpdate(
    id,
    { $set: updates },
    { new: true, runValidators: true },
  )
    .populate("id_supplier", SUPPLIER_PUBLIC_FIELDS)
    .lean()) as unknown as RawBarangStok | null;

  if (!updated) {
    throw new StokError("barang stok tidak ditemukan", 404);
  }

  return toBarangDTO(updated);
}

export async function deleteBarangStok(id: string): Promise<void> {
  assertValidStokId(id);

  const existing = await BarangStokModel.findById(id).lean();
  if (!existing) {
    throw new StokError("barang stok tidak ditemukan", 404);
  }

  const hasMutasi = await MutasiStokModel.findOne({ id_barang: id }).lean();
  if (hasMutasi) {
    throw new StokError(
      "barang stok tidak dapat dihapus karena sudah memiliki riwayat mutasi",
      409,
    );
  }

  await BarangStokModel.findByIdAndDelete(id).lean();
}

export async function listMutasiByBarang(
  barangId: string,
  jenisFilter?: string,
): Promise<MutasiStokDTO[]> {
  assertValidStokId(barangId);

  const barang = await BarangStokModel.findById(barangId).lean();
  if (!barang) {
    throw new StokError("barang stok tidak ditemukan", 404);
  }

  const query: Record<string, unknown> = { id_barang: barang._id };
  if (jenisFilter?.trim()) {
    const trimmed = jenisFilter.trim();
    if (!VALID_JENIS_MUTASI.has(trimmed as JenisMutasiStok)) {
      throw new StokError("jenis mutasi harus MASUK atau KELUAR", 400);
    }
    query.jenis = trimmed;
  }

  const rows = (await MutasiStokModel.find(query)
    .sort({ createdAt: -1 })
    .lean()) as unknown as RawMutasiStok[];

  return rows.map(toMutasiDTO);
}

export async function catatMutasiStok(
  barangId: string,
  userId: string,
  input: Record<string, unknown>,
): Promise<{
  barang: BarangStokDTO;
  mutasi: MutasiStokDTO;
  alert_stok_minimum: boolean;
}> {
  assertValidStokId(barangId);
  const { jenis, qty, keterangan } = validateMutasiInput(input);

  const delta = jenis === "MASUK" ? qty : -qty;
  const filter: Record<string, unknown> =
    jenis === "KELUAR"
      ? { _id: barangId, jumlah_stok: { $gte: qty } }
      : { _id: barangId };

  const updated = (await BarangStokModel.findOneAndUpdate(
    filter,
    { $inc: { jumlah_stok: delta } },
    { new: true, runValidators: true },
  )
    .populate("id_supplier", SUPPLIER_PUBLIC_FIELDS)
    .lean()) as unknown as RawBarangStok | null;

  if (!updated) {
    const existing = await BarangStokModel.findById(barangId).lean();
    if (!existing) {
      throw new StokError("barang stok tidak ditemukan", 404);
    }
    throw new StokError("jumlah stok keluar melebihi stok yang tersedia", 409);
  }

  const stokSesudah = updated.jumlah_stok;
  const stokSebelum = stokSesudah - delta;

  let mutasiCreated: RawMutasiStok;
  try {
    mutasiCreated = (await MutasiStokModel.create({
      id_barang: updated._id,
      id_user: userId,
      jenis,
      qty,
      stok_sebelum: stokSebelum,
      stok_sesudah: stokSesudah,
      ...(keterangan !== undefined ? { keterangan } : {}),
    })) as unknown as RawMutasiStok;
  } catch (error) {
    // Compensate atomic stock change if writing the audit record fails.
    await BarangStokModel.updateOne(
      { _id: updated._id },
      { $inc: { jumlah_stok: -delta } },
    );
    throw error;
  }

  const barangDto = toBarangDTO(updated);

  return {
    barang: barangDto,
    mutasi: toMutasiDTO(mutasiCreated),
    alert_stok_minimum: barangDto.is_stok_minimum,
  };
}
