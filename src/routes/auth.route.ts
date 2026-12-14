import { Hono } from "hono";
import { signInHandler } from "../handlers/sign-in";
import { logoutHandler } from "../handlers/logout";

const authRoute = new Hono();

authRoute.post("/login", signInHandler);
authRoute.post("/logout", logoutHandler);

export default authRoute;
