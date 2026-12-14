import { Hono } from "hono";
import { ConnectDB } from "./database/db";
import { UserModel, Users } from "./models/users";
import authRoute from "./routes/auth.route";

const app = new Hono();
await ConnectDB();

app.route("/api", authRoute);

app.get("/", (c) => {
  return c.json({
    ok: "hihu",
  });
});

const port = Number(process.env.APP_PORT) || 3000;
console.log(`server berjalan pada http://localhost:${port}`);

export default {
  port,
  fetch: app.fetch,
};
