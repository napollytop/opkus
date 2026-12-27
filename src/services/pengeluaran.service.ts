import mongoose, { Types } from "mongoose";
import { PengeluaranModel } from "../models/pengeluaran";

export class PengeluaranError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409,
  ) {
    super(message);
    this.name = "PengeluaranError";
  }
}

type RawPengeluaran = {
  _id: Types.ObjectId | string;
  id_user: string;
  tanggal: Date | string;
  kategori: string;
  nominal: number;
  keterangan?: string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
};

export type PengeluaranDTO = {
  id: string;
  id_user: string;
  tanggal: Date;
  kategori: string;
  nominal: number;
  keterangan?: string;
  createdAt?: Date;
  updatedAt?: Date;
};

export type PengeluaranFilterInput = {
  kategori?: string;
  mulai?: string;
  selesai?: string;
  q?: string;
};

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function toDTO(row: RawPengeluaran): PengeluaranDTO {
  return {
    id: String(row._id),
    id_user: row.id_user,
    tanggal: new Date(row.tanggal),
    kategori: row.kategori,
    nominal: row.nominal,
    ...(row.keterangan !== undefined ? { keterangan: row.keterangan } : {}),
    ...(row.createdAt ? { createdAt: new Date(row.createdAt) } : {}),
    ...(row.updatedAt ? { updatedAt: new Date(row.updatedAt) } : {}),
  };
}

export function assertValidPengeluaranId(id: string): void {
  if (!mongoose.isValidObjectId(id)) {
    throw new PengeluaranError("ID pengeluaran tidak valid", 400);
  }
}

export function parseDateInput(
  value: unknown,
  field: string,
  options?: { endOfDay?: boolean },
): Date {
  if (typeof value !== "string" || !value.trim()) {
    throw new PengeluaranError(`${field} wajib diisi`, 400);
  }

  const trimmed = value.trim();
  const dateOnlyMatch = DATE_ONLY_PATTERN.exec(trimmed);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    const iso = options?.endOfDay
      ? `${trimmed}T23:59:59.999Z`
      : `${trimmed}T00:00:00.000Z`;
    const date = new Date(iso);
    if (
      Number.isNaN(date.getTime()) ||
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() + 1 !== month ||
      date.getUTCDate() !== day
    ) {
      throw new PengeluaranError(`${field} bukan tanggal yang valid`, 400);
    }
    return date;
  }

  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) {
    throw new PengeluaranError(`${field} bukan tanggal yang valid`, 400);
  }
  return date;
}

function validateNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new PengeluaranError(`${field} wajib diisi`, 400);
  }
  return value.trim();
}

export function validateNominal(value: unknown): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value <= 0
  ) {
    throw new PengeluaranError(
      "nominal harus berupa angka bulat lebih dari 0",
      400,
    );
  }
  return value;
}

function validateKeterangan(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") {
    throw new PengeluaranError("keterangan harus berupa string", 400);
  }
  const trimmed = value.trim();
  return trimmed || undefined;
}

export function validatePengeluaranCreate(
  input: Record<string, unknown>,
): {
  tanggal: Date;
  kategori: string;
  nominal: number;
  keterangan?: string;
} {
  const tanggal = parseDateInput(input.tanggal, "tanggal");
  const kategori = validateNonEmptyString(input.kategori, "kategori");
  const nominal = validateNominal(input.nominal);
  const keterangan = validateKeterangan(input.keterangan);

  return {
    tanggal,
    kategori,
    nominal,
    ...(keterangan !== undefined ? { keterangan } : {}),
  };
}

export function validatePengeluaranUpdate(
  input: Record<string, unknown>,
): Record<string, unknown> {
  const updates: Record<string, unknown> = {};

  if ("tanggal" in input) {
    updates.tanggal = parseDateInput(input.tanggal, "tanggal");
  }
  if ("kategori" in input) {
    updates.kategori = validateNonEmptyString(input.kategori, "kategori");
  }
  if ("nominal" in input) {
    updates.nominal = validateNominal(input.nominal);
  }
  if ("keterangan" in input) {
    if (input.keterangan === null || input.keterangan === "") {
      updates.keterangan = "";
    } else if (typeof input.keterangan === "string") {
      updates.keterangan = input.keterangan.trim();
    } else {
      throw new PengeluaranError("keterangan harus berupa string", 400);
    }
  }

  if (Object.keys(updates).length === 0) {
    throw new PengeluaranError(
      "tidak ada field pengeluaran yang valid untuk diperbarui",
      400,
    );
  }

  return updates;
}

export function buildPengeluaranQuery(
  filters: PengeluaranFilterInput,
): Record<string, unknown> {
  const query: Record<string, unknown> = {};

  if (filters.kategori?.trim()) {
    query.kategori = new RegExp(
      `^${escapeRegex(filters.kategori.trim())}$`,
      "i",
    );
  }

  const tanggalRange: { $gte?: Date; $lte?: Date } = {};
  if (filters.mulai?.trim()) {
    tanggalRange.$gte = parseDateInput(filters.mulai, "mulai");
  }
  if (filters.selesai?.trim()) {
    tanggalRange.$lte = parseDateInput(filters.selesai, "selesai", {
      endOfDay: true,
    });
  }
  if (tanggalRange.$gte && tanggalRange.$lte && tanggalRange.$gte > tanggalRange.$lte) {
    throw new PengeluaranError(
      "tanggal mulai tidak boleh lebih besar dari tanggal selesai",
      400,
    );
  }
  if (Object.keys(tanggalRange).length > 0) {
    query.tanggal = tanggalRange;
  }

  if (filters.q?.trim()) {
    const pattern = new RegExp(escapeRegex(filters.q.trim()), "i");
    query.$or = [{ kategori: pattern }, { keterangan: pattern }];
  }

  return query;
}

export async function listPengeluaran(
  filters: PengeluaranFilterInput = {},
): Promise<{ total_nominal: number; data: PengeluaranDTO[] }> {
  const query = buildPengeluaranQuery(filters);
  const rows = (await PengeluaranModel.find(query)
    .sort({ tanggal: -1, createdAt: -1 })
    .lean()) as unknown as RawPengeluaran[];

  const data = rows.map(toDTO);
  const total_nominal = data.reduce((sum, item) => sum + item.nominal, 0);

  return { total_nominal, data };
}

export async function getPengeluaranById(id: string): Promise<PengeluaranDTO> {
  assertValidPengeluaranId(id);

  const row = (await PengeluaranModel.findById(
    id,
  ).lean()) as unknown as RawPengeluaran | null;
  if (!row) {
    throw new PengeluaranError("pengeluaran tidak ditemukan", 404);
  }

  return toDTO(row);
}

export async function createPengeluaran(
  userId: string,
  input: Record<string, unknown>,
): Promise<PengeluaranDTO> {
  const data = validatePengeluaranCreate(input);
  const created = await PengeluaranModel.create({
    id_user: userId,
    ...data,
  });

  return toDTO(created as unknown as RawPengeluaran);
}

export async function updatePengeluaran(
  id: string,
  input: Record<string, unknown>,
): Promise<PengeluaranDTO> {
  assertValidPengeluaranId(id);
  const updates = validatePengeluaranUpdate(input);

  const updated = (await PengeluaranModel.findByIdAndUpdate(
    id,
    { $set: updates },
    { new: true, runValidators: true },
  ).lean()) as unknown as RawPengeluaran | null;

  if (!updated) {
    throw new PengeluaranError("pengeluaran tidak ditemukan", 404);
  }

  return toDTO(updated);
}

export async function deletePengeluaran(id: string): Promise<void> {
  assertValidPengeluaranId(id);

  const deleted = await PengeluaranModel.findByIdAndDelete(id).lean();
  if (!deleted) {
    throw new PengeluaranError("pengeluaran tidak ditemukan", 404);
  }
}
