import { Hono } from "hono";
import {requireAuth,requiredRole,type AuthVariables,} from "../middlewares/auth.middleware";

import { getMenu } from "../handlers/menu/get_menu";
import { postMenu } from "../handlers/menu/post_menu";
import { editMenu } from "../handlers/menu/edit_menu";
import { deleteMenu } from "../handlers/menu/delete_menu";

const orderRoutes = new Hono<{ Variables: AuthVariables }>();

//getmenu 
orderRoutes.get("/menu", requireAuth, requiredRole("owner", "cashier"), getMenu); 
// postMenu
orderRoutes.post("/tambah-menu", requireAuth, requiredRole("owner"), postMenu);
// edit menu
orderRoutes.patch("/edit-menu/:id", requireAuth, requiredRole("owner"), editMenu);
// delete menu
orderRoutes.delete("/delete-menu/:id", requireAuth, requiredRole("owner"), deleteMenu)

export default orderRoutes;
