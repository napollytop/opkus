import type { Context } from "hono";
import type { AuthVariables } from "../../middlewares/auth.middleware";
import {
  createPengeluaran,
  deletePengeluaran,
  getPengeluaranById,
  listPengeluaran,
  PengeluaranError,
  updatePengeluaran,
} from "../../services/pengeluaran.service";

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

function handlePengeluaranError(c: Context, error: unknown) {
  if (error instanceof PengeluaranError) {
    return c.json({ message: error.message }, error.status);
  }
  throw error;
}

export async function getListPengeluaran(
  c: Context<{ Variables: AuthVariables }>,
) {
  try {
    const result = await listPengeluaran({
      kategori: c.req.query("kategori"),
      mulai: c.req.query("mulai"),
      selesai: c.req.query("selesai"),
      q: c.req.query("q"),
    });
    return c.json(
      {
        message: "daftar pengeluaran berhasil diambil",
        ...result,
      },
      200,
    );
  } catch (error) {
    return handlePengeluaranError(c, error);
  }
}

export async function getDetailPengeluaran(
  c: Context<{ Variables: AuthVariables }>,
) {
  try {
    const data = await getPengeluaranById(c.req.param("id") ?? "");
    return c.json({ message: "detail pengeluaran berhasil diambil", data }, 200);
  } catch (error) {
    return handlePengeluaranError(c, error);
  }
}

export async function postPengeluaran(
  c: Context<{ Variables: AuthVariables }>,
) {
  const body = await readJson(c);
  if (isResponse(body)) return body;

  try {
    const data = await createPengeluaran(c.get("user").id, body);
    return c.json({ message: "pengeluaran berhasil dicatat", data }, 201);
  } catch (error) {
    return handlePengeluaranError(c, error);
  }
}

export async function patchPengeluaran(
  c: Context<{ Variables: AuthVariables }>,
) {
  const body = await readJson(c);
  if (isResponse(body)) return body;

  try {
    const data = await updatePengeluaran(c.req.param("id") ?? "", body);
    return c.json({ message: "pengeluaran berhasil diperbarui", data }, 200);
  } catch (error) {
    return handlePengeluaranError(c, error);
  }
}

export async function removePengeluaran(
  c: Context<{ Variables: AuthVariables }>,
) {
  try {
    await deletePengeluaran(c.req.param("id") ?? "");
    return c.json({ message: "pengeluaran berhasil dihapus" }, 200);
  } catch (error) {
    return handlePengeluaranError(c, error);
  }
}
