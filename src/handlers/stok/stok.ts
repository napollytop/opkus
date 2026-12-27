import type { Context } from "hono";
import type { AuthVariables } from "../../middlewares/auth.middleware";
import {
  catatMutasiStok,
  createBarangStok,
  deleteBarangStok,
  getBarangStokById,
  listBarangStok,
  listMutasiByBarang,
  listStokMinimum,
  StokError,
  updateBarangStok,
} from "../../services/stok.service";

async function readJson(
  c: Context,
): Promise<Record<string, unknown> | Response> {
  let value: unknown;
  try {
    value = await c.req.json();
  } catch {
    return c.json({ message: "body harus berupa JSON yang valid" }, 400);
  }

  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return c.json({ message: "body request harus berupa object JSON" }, 400);
  }

  return value as Record<string, unknown>;
}

function isResponse(
  value: Record<string, unknown> | Response,
): value is Response {
  return value instanceof Response;
}

function handleStokError(c: Context, error: unknown) {
  if (error instanceof StokError) {
    return c.json({ message: error.message }, error.status);
  }
  throw error;
}

export async function getListStok(
  c: Context<{ Variables: AuthVariables }>,
) {
  try {
    const data = await listBarangStok({
      id_supplier: c.req.query("id_supplier"),
      q: c.req.query("q"),
      stok_minimum: c.req.query("stok_minimum"),
    });
    return c.json({ message: "daftar barang stok berhasil diambil", data }, 200);
  } catch (error) {
    return handleStokError(c, error);
  }
}

export async function getListStokMinimum(
  c: Context<{ Variables: AuthVariables }>,
) {
  try {
    const data = await listStokMinimum();
    return c.json(
      {
        message: "daftar alert stok minimum berhasil diambil",
        total: data.length,
        data,
      },
      200,
    );
  } catch (error) {
    return handleStokError(c, error);
  }
}

export async function getDetailStok(
  c: Context<{ Variables: AuthVariables }>,
) {
  try {
    const data = await getBarangStokById(c.req.param("id") ?? "");
    return c.json({ message: "detail barang stok berhasil diambil", data }, 200);
  } catch (error) {
    return handleStokError(c, error);
  }
}

export async function postStok(c: Context<{ Variables: AuthVariables }>) {
  const body = await readJson(c);
  if (isResponse(body)) return body;

  try {
    const data = await createBarangStok(body);
    return c.json({ message: "barang stok berhasil ditambahkan", data }, 201);
  } catch (error) {
    return handleStokError(c, error);
  }
}

export async function patchStok(c: Context<{ Variables: AuthVariables }>) {
  const body = await readJson(c);
  if (isResponse(body)) return body;

  try {
    const data = await updateBarangStok(c.req.param("id") ?? "", body);
    return c.json({ message: "barang stok berhasil diperbarui", data }, 200);
  } catch (error) {
    return handleStokError(c, error);
  }
}

export async function removeStok(c: Context<{ Variables: AuthVariables }>) {
  try {
    await deleteBarangStok(c.req.param("id") ?? "");
    return c.json({ message: "barang stok berhasil dihapus" }, 200);
  } catch (error) {
    return handleStokError(c, error);
  }
}

export async function getMutasiStok(
  c: Context<{ Variables: AuthVariables }>,
) {
  try {
    const data = await listMutasiByBarang(
      c.req.param("id") ?? "",
      c.req.query("jenis"),
    );
    return c.json({ message: "riwayat mutasi stok berhasil diambil", data }, 200);
  } catch (error) {
    return handleStokError(c, error);
  }
}

export async function postMutasiStok(
  c: Context<{ Variables: AuthVariables }>,
) {
  const body = await readJson(c);
  if (isResponse(body)) return body;

  try {
    const data = await catatMutasiStok(
      c.req.param("id") ?? "",
      c.get("user").id,
      body,
    );
    return c.json({ message: "mutasi stok berhasil dicatat", data }, 201);
  } catch (error) {
    return handleStokError(c, error);
  }
}
