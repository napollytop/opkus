import type { Context } from "hono";
import type { AuthVariables } from "../../middlewares/auth.middleware";
import {
  formatLaporanCsv,
  generateLaporanKeuangan,
  LaporanError,
} from "../../services/laporan.service";

function handleLaporanError(c: Context, error: unknown) {
  if (error instanceof LaporanError) {
    return c.json({ message: error.message }, error.status);
  }
  throw error;
}

export async function getLaporanKeuangan(
  c: Context<{ Variables: AuthVariables }>,
) {
  try {
    const data = await generateLaporanKeuangan({
      periode: c.req.query("periode"),
      mulai: c.req.query("mulai"),
      selesai: c.req.query("selesai"),
    });
    return c.json({ message: "laporan keuangan berhasil dibuat", data }, 200);
  } catch (error) {
    return handleLaporanError(c, error);
  }
}

export async function getExportLaporan(
  c: Context<{ Variables: AuthVariables }>,
) {
  const format = (c.req.query("format") ?? "csv").trim().toLowerCase();
  if (format !== "csv") {
    return c.json(
      { message: "format ekspor belum didukung; gunakan format=csv" },
      400,
    );
  }

  try {
    const data = await generateLaporanKeuangan({
      periode: c.req.query("periode"),
      mulai: c.req.query("mulai"),
      selesai: c.req.query("selesai"),
    });
    const csv = formatLaporanCsv(data);
    const startDate = data.periode.mulai.toISOString().slice(0, 10);
    const endDate = data.periode.selesai.toISOString().slice(0, 10);

    return c.body(csv, 200, {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="laporan-opkus-${startDate}-${endDate}.csv"`,
    });
  } catch (error) {
    return handleLaporanError(c, error);
  }
}
