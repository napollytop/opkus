import { Context } from "hono";
import { createAuth } from "./auth";

type CashierRecord = {
  id: string;
  name: string;
  email: string;
  staffRole?: string;
};

export async function getKasir(c: Context) {
  const auth = await createAuth();
  const ctx = await auth.$context;

  const users = (await ctx.internalAdapter.listUsers(50, 0, undefined, [
    {
      field: "staffRole",
      operator: "eq",
      value: "cashier",
    },
  ])) as CashierRecord[];

  if (!users) {
    return c.json(
      {
        error: "data gagal di ambil",
      },
      500,
    );
  }

  return c.json(
    {
      data: users.map(({ id, name, email }) => ({ id, name, email })),
    },
    200,
  );
}

export async function createKasir(c: Context) {
  const input = await c.req.json<{
    name?: string;
    email?: string;
    password?: string;
  }>();

  if (!input.name || !input.email || !input.password) {
    return c.json(
      {
        error: "nama, email dan password wajib di isi",
      },
      400,
    );
  }

  const auth = await createAuth();
  const newKasir = await auth.api.createUser({
    body: {
      name: input.name,
      email: input.email,
      password: input.password,
      role: "user",
      data: { staffRole: "cashier" },
    },
  });

  return c.json(
    {
      message: "kasir baru berhasil di buat",
      data: newKasir,
    },
    201,
  );
}

export async function deleteKasir(c: Context) {
  try {
    const userId = c.req.param("userId");

    if (!userId) {
      return c.json({ error: "ID user wajib diisi" }, 400);
    }

    const auth = await createAuth();
    const ctx = await auth.$context;

    const target = (await ctx.internalAdapter.findUserById(
      userId,
    )) as CashierRecord | null;

    if (!target || target.staffRole !== "cashier") {
      return c.json({ error: "Akun kasir tidak ditemukan" }, 404);
    }

    await ctx.internalAdapter.deleteUser(userId);
    await ctx.internalAdapter.deleteUserSessions(userId);

    return c.json({ message: "Akun kasir berhasil dihapus" });
  } catch (error) {
    return c.json(
      {
        error: "something goes wrong",
      },
      500,
    );
  }
}

export async function editKasir(c: Context) {
  try {
    const userId = c.req.param("userId");

    if (!userId) {
      return c.json({ error: "ID user wajib diisi" }, 400);
    }

    const input = await c.req.json<{ name?: string }>();
    const name = input.name?.trim();

    if (!name) {
      return c.json({ error: "Nama wajib diisi" }, 400);
    }

    const auth = await createAuth();
    const ctx = await auth.$context;

    const target = (await ctx.internalAdapter.findUserById(
      userId,
    )) as CashierRecord | null;

    if (!target || target.staffRole !== "cashier") {
      return c.json({ error: "Akun kasir tidak ditemukan" }, 404);
    }

    const updatedUser = await ctx.internalAdapter.updateUser(userId, { name });

    return c.json({ data: updatedUser });
  } catch (error) {
    return c.json(
      {
        error: "terjadi sesuatu bang",
      },
      500,
    );
  }
}
