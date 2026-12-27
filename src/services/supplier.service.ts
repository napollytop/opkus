import mongoose, { Types } from "mongoose";
import { SupplierModel, type Supplier } from "../models/supplier";

export class SupplierError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409,
  ) {
    super(message);
    this.name = "SupplierError";
  }
}

type RawSupplier = Supplier & {
  _id: Types.ObjectId | string;
};

export type SupplierDTO = {
  id: string;
  nama_supplier: string;
  kategori_barang: string;
  no_kontak: string;
  alamat: string;
  kecamatan: string;
  koordinat: {
    latitude: number;
    longitude: number;
  };
  latitude: number;
  longitude: number;
  createdAt?: Date;
  updatedAt?: Date;
};

export type SupplierFilterInput = {
  kecamatan?: string;
  kategori_barang?: string;
  q?: string;
};

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function toDTO(row: RawSupplier): SupplierDTO {
  return {
    id: String(row._id),
    nama_supplier: row.nama_supplier,
    kategori_barang: row.kategori_barang,
    no_kontak: row.no_kontak,
    alamat: row.alamat,
    kecamatan: row.kecamatan,
    koordinat: {
      latitude: row.latitude,
      longitude: row.longitude,
    },
    latitude: row.latitude,
    longitude: row.longitude,
    ...(row.createdAt ? { createdAt: new Date(row.createdAt) } : {}),
    ...(row.updatedAt ? { updatedAt: new Date(row.updatedAt) } : {}),
  };
}

function validateNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new SupplierError(`${field} wajib diisi`, 400);
  }
  return value.trim();
}

function validateCoordinate(
  value: unknown,
  field: "latitude" | "longitude",
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new SupplierError(`${field} harus berupa angka yang valid`, 400);
  }

  const [min, max] = field === "latitude" ? [-90, 90] : [-180, 180];
  if (value < min || value > max) {
    throw new SupplierError(
      `${field} harus berada di antara ${min} dan ${max}`,
      400,
    );
  }

  return value;
}

export function assertValidSupplierId(id: string): void {
  if (!mongoose.isValidObjectId(id)) {
    throw new SupplierError("ID supplier tidak valid", 400);
  }
}

export function validateSupplierCreate(input: Record<string, unknown>): Supplier {
  return {
    nama_supplier: validateNonEmptyString(input.nama_supplier, "nama_supplier"),
    kategori_barang: validateNonEmptyString(
      input.kategori_barang,
      "kategori_barang",
    ),
    no_kontak: validateNonEmptyString(input.no_kontak, "no_kontak"),
    alamat: validateNonEmptyString(input.alamat, "alamat"),
    kecamatan: validateNonEmptyString(input.kecamatan, "kecamatan"),
    latitude: validateCoordinate(input.latitude, "latitude"),
    longitude: validateCoordinate(input.longitude, "longitude"),
  };
}

export function validateSupplierUpdate(
  input: Record<string, unknown>,
): Partial<Supplier> {
  const updates: Partial<Supplier> = {};

  if ("nama_supplier" in input) {
    updates.nama_supplier = validateNonEmptyString(
      input.nama_supplier,
      "nama_supplier",
    );
  }
  if ("kategori_barang" in input) {
    updates.kategori_barang = validateNonEmptyString(
      input.kategori_barang,
      "kategori_barang",
    );
  }
  if ("no_kontak" in input) {
    updates.no_kontak = validateNonEmptyString(input.no_kontak, "no_kontak");
  }
  if ("alamat" in input) {
    updates.alamat = validateNonEmptyString(input.alamat, "alamat");
  }
  if ("kecamatan" in input) {
    updates.kecamatan = validateNonEmptyString(input.kecamatan, "kecamatan");
  }
  if ("latitude" in input) {
    updates.latitude = validateCoordinate(input.latitude, "latitude");
  }
  if ("longitude" in input) {
    updates.longitude = validateCoordinate(input.longitude, "longitude");
  }

  if (Object.keys(updates).length === 0) {
    throw new SupplierError(
      "tidak ada field supplier yang valid untuk diperbarui",
      400,
    );
  }

  return updates;
}

export function buildSupplierQuery(
  filters: SupplierFilterInput,
): Record<string, unknown> {
  const query: Record<string, unknown> = {};

  if (filters.kecamatan?.trim()) {
    query.kecamatan = new RegExp(`^${escapeRegex(filters.kecamatan.trim())}$`, "i");
  }

  if (filters.kategori_barang?.trim()) {
    query.kategori_barang = new RegExp(
      `^${escapeRegex(filters.kategori_barang.trim())}$`,
      "i",
    );
  }

  if (filters.q?.trim()) {
    const pattern = new RegExp(escapeRegex(filters.q.trim()), "i");
    query.$or = [
      { nama_supplier: pattern },
      { kategori_barang: pattern },
      { alamat: pattern },
      { kecamatan: pattern },
    ];
  }

  return query;
}

export async function listSuppliers(
  filters: SupplierFilterInput = {},
): Promise<SupplierDTO[]> {
  const query = buildSupplierQuery(filters);
  const rows = (await SupplierModel.find(query)
    .sort({ nama_supplier: 1 })
    .lean()) as unknown as RawSupplier[];

  return rows.map(toDTO);
}

export async function getSupplierById(id: string): Promise<SupplierDTO> {
  assertValidSupplierId(id);

  const row = (await SupplierModel.findById(
    id,
  ).lean()) as unknown as RawSupplier | null;
  if (!row) {
    throw new SupplierError("supplier tidak ditemukan", 404);
  }

  return toDTO(row);
}

export async function createSupplier(
  input: Record<string, unknown>,
): Promise<SupplierDTO> {
  const data = validateSupplierCreate(input);
  const created = await SupplierModel.create(data);
  return toDTO(created as unknown as RawSupplier);
}

export async function updateSupplier(
  id: string,
  input: Record<string, unknown>,
): Promise<SupplierDTO> {
  assertValidSupplierId(id);
  const updates = validateSupplierUpdate(input);

  const updated = (await SupplierModel.findByIdAndUpdate(
    id,
    { $set: updates },
    { new: true, runValidators: true },
  ).lean()) as unknown as RawSupplier | null;

  if (!updated) {
    throw new SupplierError("supplier tidak ditemukan", 404);
  }

  return toDTO(updated);
}

export async function deleteSupplier(id: string): Promise<void> {
  assertValidSupplierId(id);

  const deleted = await SupplierModel.findByIdAndDelete(id).lean();
  if (!deleted) {
    throw new SupplierError("supplier tidak ditemukan", 404);
  }
}
