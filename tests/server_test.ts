import { Hono } from "hono";
import { createAuth } from "./better_auth_test";

const app = new Hono();

app.on(["POST", "GET"], "/api/auth/*", async (c) => {
  const auth = await createAuth();
  return auth.handler(c.req.raw);
});

export default {
  port: 3000,
  fetch: app.fetch,
};
