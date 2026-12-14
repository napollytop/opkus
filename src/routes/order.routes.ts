import { Hono } from "hono";
import {
  requireAuth,
  requiredRole,
  type AuthVariables,
} from "../middlewares/auth.middleware";

const orderRoutes = new Hono<{ Variables: AuthVariables }>();

orderRoutes.post(
  "/test-order",
  requireAuth,
  requiredRole("owner", "cashier"),
  async (c) => {
    const user = c.get("user");
    const body = await c.req.json();

    return c.json({
      message: "Order di buat",
      createdBy: user.id,
      role: user.role,
      data: body,
    });
  },
);

// owner routes
orderRoutes.delete(
  "/test-order/:id",
  requireAuth,
  requiredRole("owner"),
  async (c) => {
    const id = c.req.param("id");
    return c.json({
      message: `order${id}, di hapus oleh owner`,
    });
  },
);

export default orderRoutes;
