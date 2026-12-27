import { Hono } from "hono";
import { requireAuth, requiredRole, type AuthVariables } from "../middlewares/auth.middleware";

import { getMeja } from "../handlers/meja/get_meja";
import { postMeja } from "../handlers/meja/post_meja";
import { editMeja } from "../handlers/meja/edit_meja";
import { deleteMeja } from "../handlers/meja/delete_meja";


const mejaRoutes = new Hono<{Variables: AuthVariables}>();

mejaRoutes.get("/meja", requireAuth, requiredRole("cashier", "owner"), getMeja);
mejaRoutes.post("/tambah-meja", requireAuth, requiredRole("owner"), postMeja);
mejaRoutes.patch("/edit-meja/:nomor_meja", requireAuth, requiredRole("owner"), editMeja);
mejaRoutes.delete("/hapus-meja/:nomor_meja", requireAuth, requiredRole("owner"), deleteMeja);


export default mejaRoutes;