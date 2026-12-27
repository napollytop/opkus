import type { Context } from "hono";
import type { AuthVariables } from "../../middlewares/auth.middleware";
import {
  createSupplier,
  deleteSupplier,
  getSupplierById,
  listSuppliers,
  SupplierError,
  updateSupplier,
} from "../../services/supplier.service";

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

function handleSupplierError(c: Context, error: unknown) {
  if (error instanceof SupplierError) {
    return c.json({ message: error.message }, error.status);
  }
  throw error;
}

export async function getListSupplier(
  c: Context<{ Variables: AuthVariables }>,
) {
  try {
    const data = await listSuppliers({
      kecamatan: c.req.query("kecamatan"),
      kategori_barang: c.req.query("kategori_barang"),
      q: c.req.query("q"),
    });
    return c.json({ message: "daftar supplier berhasil diambil", data }, 200);
  } catch (error) {
    return handleSupplierError(c, error);
  }
}

export async function getDetailSupplier(
  c: Context<{ Variables: AuthVariables }>,
) {
  try {
    const data = await getSupplierById(c.req.param("id") ?? "");
    return c.json({ message: "detail supplier berhasil diambil", data }, 200);
  } catch (error) {
    return handleSupplierError(c, error);
  }
}

export async function postSupplier(
  c: Context<{ Variables: AuthVariables }>,
) {
  const body = await readJson(c);
  if (isResponse(body)) return body;

  try {
    const data = await createSupplier(body);
    return c.json({ message: "supplier berhasil ditambahkan", data }, 201);
  } catch (error) {
    return handleSupplierError(c, error);
  }
}

export async function patchSupplier(
  c: Context<{ Variables: AuthVariables }>,
) {
  const body = await readJson(c);
  if (isResponse(body)) return body;

  try {
    const data = await updateSupplier(c.req.param("id") ?? "", body);
    return c.json({ message: "supplier berhasil diperbarui", data }, 200);
  } catch (error) {
    return handleSupplierError(c, error);
  }
}

export async function removeSupplier(
  c: Context<{ Variables: AuthVariables }>,
) {
  try {
    await deleteSupplier(c.req.param("id") ?? "");
    return c.json({ message: "supplier berhasil dihapus" }, 200);
  } catch (error) {
    return handleSupplierError(c, error);
  }
}
