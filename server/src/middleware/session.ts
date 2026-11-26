import { getCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { SESSION_COOKIE, findSessionUser } from "../auth/session";
import { getDb } from "../db";
import type { AppEnv } from "../env";

/** Puts the database client and the signed-in user (or null) on the context. */
export const session = () =>
  createMiddleware<AppEnv>(async (c, next) => {
    const db = getDb(c.env.DB);
    c.set("db", db);
    const token = getCookie(c, SESSION_COOKIE);
    c.set("user", token ? await findSessionUser(db, token) : null);
    await next();
  });
