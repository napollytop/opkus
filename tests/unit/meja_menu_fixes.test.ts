import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { Hono } from "hono";
import mongoose, { Types } from "mongoose";
import { MejaModel } from "../../src/models/meja";
import { MenuModel } from "../../src/models/menu";
import { deleteMeja } from "../../src/handlers/meja/delete_meja";
import { editMeja } from "../../src/handlers/meja/edit_meja";
import { postMeja } from "../../src/handlers/meja/post_meja";
import { deleteMenu } from "../../src/handlers/menu/delete_menu";
import { editMenu } from "../../src/handlers/menu/edit_menu";
import { postMenu } from "../../src/handlers/menu/post_menu";
import orderRoutes from "../../src/routes/order.routes";

type MockMeja = {
  _id: Types.ObjectId;
  nomor_meja: string;
  status_meja: "kosong" | "terisi";
  active_transaksi_id: Types.ObjectId | null;
};

type MockMenu = {
  _id: Types.ObjectId;
  kode_menu: string;
  nama_menu: string;
  kategori: "makanan" | "minuman";
  harga_satuan: Types.Decimal128;
  status_tersedia: boolean;
};

const app = new Hono();
app.post("/meja", postMeja);
app.patch("/meja/:nomor_meja", editMeja);
app.delete("/meja/:nomor_meja", deleteMeja);
app.post("/menu", postMenu);
app.patch("/menu/:id", editMenu);
app.delete("/menu/:id", deleteMenu);
app.route("/api/v2/", orderRoutes);

function dec(value: number) {
  return mongoose.Types.Decimal128.fromString(String(value));
}

describe("meja & menu CRUD bug fixes", () => {
  let mejaStore: MockMeja[] = [];
  let menuStore: MockMenu[] = [];
  let spies: ReturnType<typeof spyOn>[] = [];

  const menuId = new Types.ObjectId();

  beforeEach(() => {
    mejaStore = [
      {
        _id: new Types.ObjectId(),
        nomor_meja: "M01",
        status_meja: "kosong",
        active_transaksi_id: null,
      },
      {
        _id: new Types.ObjectId(),
        nomor_meja: "M02",
        status_meja: "terisi",
        active_transaksi_id: new Types.ObjectId(),
      },
    ];

    menuStore = [
      {
        _id: menuId,
        kode_menu: "MN01",
        nama_menu: "Kopi Hitam",
        kategori: "minuman",
        harga_satuan: dec(10000),
        status_tersedia: true,
      },
    ];

    spies = [
      spyOn(MejaModel, "findOne").mockImplementation(
        ((query: Record<string, unknown>) => ({
          async lean() {
            const found = mejaStore.find(
              (m) => m.nomor_meja === query.nomor_meja,
            );
            return found ? { ...found } : null;
          },
        })) as never,
      ),
      spyOn(MejaModel, "findOneAndDelete").mockImplementation(
        (async (query: Record<string, unknown>) => {
          const idx = mejaStore.findIndex((m) => {
            if (m.nomor_meja !== query.nomor_meja) return false;
            if (query.status_meja && m.status_meja !== query.status_meja) {
              return false;
            }
            return true;
          });
          if (idx === -1) return null;
          const [removed] = mejaStore.splice(idx, 1);
          return removed;
        }) as never,
      ),
      spyOn(MejaModel, "findOneAndUpdate").mockImplementation(
        (async (
          query: Record<string, unknown>,
          update: { $set?: Partial<MockMeja> },
        ) => {
          const idx = mejaStore.findIndex(
            (m) => m.nomor_meja === query.nomor_meja,
          );
          if (idx === -1) return null;
          if (
            update.$set?.nomor_meja &&
            mejaStore.some(
              (m, i) => i !== idx && m.nomor_meja === update.$set?.nomor_meja,
            )
          ) {
            throw Object.assign(new Error("duplicate key"), { code: 11000 });
          }
          mejaStore[idx] = { ...mejaStore[idx], ...update.$set };
          return { ...mejaStore[idx] };
        }) as never,
      ),
      spyOn(MejaModel, "create").mockImplementation(
        (async (data: Partial<MockMeja>) => {
          if (mejaStore.some((m) => m.nomor_meja === data.nomor_meja)) {
            throw Object.assign(new Error("duplicate key"), { code: 11000 });
          }
          const created: MockMeja = {
            _id: new Types.ObjectId(),
            nomor_meja: String(data.nomor_meja),
            status_meja: data.status_meja ?? "kosong",
            active_transaksi_id: data.active_transaksi_id ?? null,
          };
          mejaStore.push(created);
          return created;
        }) as never,
      ),
      spyOn(MenuModel, "create").mockImplementation(
        (async (data: MockMenu) => {
          if (menuStore.some((m) => m.kode_menu === data.kode_menu)) {
            throw Object.assign(new Error("duplicate key"), { code: 11000 });
          }
          const created: MockMenu = {
            ...data,
            _id: new Types.ObjectId(),
          };
          menuStore.push(created);
          return created;
        }) as never,
      ),
      spyOn(MenuModel, "findByIdAndUpdate").mockImplementation(
        (async (id: string, update: { $set?: Partial<MockMenu> }) => {
          const idx = menuStore.findIndex((m) => String(m._id) === String(id));
          if (idx === -1) return null;
          if (
            update.$set?.kode_menu &&
            menuStore.some(
              (m, i) => i !== idx && m.kode_menu === update.$set?.kode_menu,
            )
          ) {
            throw Object.assign(new Error("duplicate key"), { code: 11000 });
          }
          menuStore[idx] = { ...menuStore[idx], ...update.$set };
          return { ...menuStore[idx] };
        }) as never,
      ),
      spyOn(MenuModel, "findByIdAndDelete").mockImplementation(
        (async (id: string) => {
          const idx = menuStore.findIndex((m) => String(m._id) === String(id));
          if (idx === -1) return null;
          const [removed] = menuStore.splice(idx, 1);
          return removed;
        }) as never,
      ),
    ];
  });

  afterEach(() => {
    for (const spy of spies) spy.mockRestore();
    spies = [];
  });

  test("MenuModel registers under capitalized model name 'Menu'", () => {
    expect(MenuModel.modelName).toBe("Menu");
  });

  test("dummy /test-order routes are removed", async () => {
    const postRes = await app.request("/api/v2/test-order", { method: "POST" });
    const delRes = await app.request("/api/v2/test-order/123", {
      method: "DELETE",
    });
    expect(postRes.status).toBe(404);
    expect(delRes.status).toBe(404);
  });

  test("deleteMeja refuses occupied table without deleting it and returns proper statuses", async () => {
    const occupiedRes = await app.request("/meja/M02", { method: "DELETE" });
    expect(occupiedRes.status).toBe(409);
    expect(mejaStore.some((m) => m.nomor_meja === "M02")).toBe(true);

    const missingRes = await app.request("/meja/M99", { method: "DELETE" });
    expect(missingRes.status).toBe(404);

    const okRes = await app.request("/meja/M01", { method: "DELETE" });
    expect(okRes.status).toBe(200);
    expect(mejaStore.some((m) => m.nomor_meja === "M01")).toBe(false);
  });

  test("editMeja blocks status/active_transaksi_id overwrite and enforces allowlist + HTTP codes", async () => {
    const badFieldRes = await app.request("/meja/M02", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status_meja: "kosong" }),
    });
    expect(badFieldRes.status).toBe(400);
    expect(mejaStore.find((m) => m.nomor_meja === "M02")?.status_meja).toBe(
      "terisi",
    );

    const badTxRes = await app.request("/meja/M02", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ active_transaksi_id: null }),
    });
    expect(badTxRes.status).toBe(400);

    const dupRes = await app.request("/meja/M01", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nomor_meja: "M02" }),
    });
    expect(dupRes.status).toBe(409);

    const missingRes = await app.request("/meja/M99", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nomor_meja: "M10" }),
    });
    expect(missingRes.status).toBe(404);

    const okRes = await app.request("/meja/M01", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nomor_meja: "M05" }),
    });
    expect(okRes.status).toBe(200);
    expect(mejaStore.some((m) => m.nomor_meja === "M05")).toBe(true);
  });

  test("postMeja forces initial kosong state and handles duplicate/invalid input", async () => {
    const badRes = await app.request("/meja", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nomor_meja: "   " }),
    });
    expect(badRes.status).toBe(400);

    const dupRes = await app.request("/meja", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nomor_meja: "M01" }),
    });
    expect(dupRes.status).toBe(409);

    const okRes = await app.request("/meja", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nomor_meja: "M03",
        status_meja: "terisi",
      }),
    });
    expect(okRes.status).toBe(201);
    const created = mejaStore.find((m) => m.nomor_meja === "M03");
    expect(created?.status_meja).toBe("kosong");
    expect(created?.active_transaksi_id).toBeNull();
  });

  test("menu CRUD validates ObjectId, fields, duplicates, and returns 404 when missing", async () => {
    const invalidEdit = await app.request("/menu/bukan-id", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nama_menu: "Baru" }),
    });
    expect(invalidEdit.status).toBe(400);

    const invalidDel = await app.request("/menu/bukan-id", {
      method: "DELETE",
    });
    expect(invalidDel.status).toBe(400);

    const missingEdit = await app.request(`/menu/${new Types.ObjectId()}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nama_menu: "Baru" }),
    });
    expect(missingEdit.status).toBe(404);

    const missingDel = await app.request(`/menu/${new Types.ObjectId()}`, {
      method: "DELETE",
    });
    expect(missingDel.status).toBe(404);

    const negativePrice = await app.request("/menu", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kode_menu: "MN02",
        nama_menu: "Teh Manis",
        kategori: "minuman",
        harga_satuan: -1000,
      }),
    });
    expect(negativePrice.status).toBe(400);

    const dupCreate = await app.request("/menu", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kode_menu: "MN01",
        nama_menu: "Kopi Duplikat",
        kategori: "minuman",
        harga_satuan: 12000,
      }),
    });
    expect(dupCreate.status).toBe(409);

    const emptyUpdate = await app.request(`/menu/${menuId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ unknown_field: true }),
    });
    expect(emptyUpdate.status).toBe(400);

    const okUpdate = await app.request(`/menu/${menuId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ harga_satuan: 12000, status_tersedia: false }),
    });
    expect(okUpdate.status).toBe(200);
    expect(menuStore[0].harga_satuan.toString()).toBe("12000");
    expect(menuStore[0].status_tersedia).toBe(false);

    const okDelete = await app.request(`/menu/${menuId}`, { method: "DELETE" });
    expect(okDelete.status).toBe(200);
    expect(menuStore).toHaveLength(0);
  });
});
