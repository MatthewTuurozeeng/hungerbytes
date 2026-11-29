import { LoginBody, NewPasswordBody } from "@hungerbytes/core";
import { and, eq, or } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { hashPassword, needsRehash, verifyDummy, verifyPassword } from "../auth/password";
import { SESSION_COOKIE, createSession, deleteSession, type SessionUser } from "../auth/session";
import { schema } from "../db";
import type { AppEnv } from "../env";

/** After this many wrong passwords in a row, the username is locked for LOCK_MINUTES. */
export const MAX_FAILURES = 5;
export const LOCK_MINUTES = 5;

const startSession = (c: Context<AppEnv>, token: string, expires: Date) =>
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === "https:",
    sameSite: "Lax",
    path: "/",
    expires,
  });

export const auth = new Hono<AppEnv>()
  .post("/login", async (c) => {
    const parsed = LoginBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
    const { username: login, password } = parsed.data;
    const db = c.get("db");
    const now = new Date();

    // Students can type their student ID or their username; staff use their username.
    const [user] = await db
      .select()
      .from(schema.users)
      .where(or(eq(schema.users.username, login), eq(schema.users.studentId, login)))
      .limit(1);

    // Tries are counted per account, so typing the student ID and the username
    // in turn doesn't double the guesses. Unknown names are counted as typed.
    const lockKey = user ? `user:${user.id}` : login;
    const [attempts] = await db
      .select()
      .from(schema.loginAttempts)
      .where(eq(schema.loginAttempts.username, lockKey));
    if (attempts?.lockedUntil && attempts.lockedUntil > now.toISOString()) {
      const retryAfterSec = Math.ceil((Date.parse(attempts.lockedUntil) - now.getTime()) / 1000);
      return c.json({ error: "too_many_attempts", retryAfterSec }, 429);
    }

    const ok = user ? await verifyPassword(password, user) : await verifyDummy(password);

    if (!user || !ok) {
      const failures = (attempts?.lockedUntil ? 0 : (attempts?.failures ?? 0)) + 1;
      const locked = failures >= MAX_FAILURES;
      const lockedUntil = locked
        ? new Date(now.getTime() + LOCK_MINUTES * 60_000).toISOString()
        : null;
      await db
        .insert(schema.loginAttempts)
        .values({ username: lockKey, failures, lockedUntil })
        .onConflictDoUpdate({
          target: schema.loginAttempts.username,
          set: { failures, lockedUntil },
        });
      if (locked) {
        return c.json({ error: "too_many_attempts", retryAfterSec: LOCK_MINUTES * 60 }, 429);
      }
      return c.json({ error: "wrong_credentials", attemptsLeft: MAX_FAILURES - failures }, 401);
    }

    await db.delete(schema.loginAttempts).where(eq(schema.loginAttempts.username, lockKey));

    // Only someone with the right password learns that the account is off.
    if (user.disabledAt) return c.json({ error: "account_off" }, 403);

    if (needsRehash(user.passwordHash)) {
      const fresh = await hashPassword(password);
      await db.update(schema.users).set(fresh).where(eq(schema.users.id, user.id));
    }

    const { token, expiresAt } = await createSession(db, user, now);
    startSession(c, token, expiresAt);

    const me: SessionUser = {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      studentId: user.studentId,
      role: user.role,
      mustChangePassword: user.mustChangePassword,
    };
    return c.json({ user: me });
  })

  /** First login: replace the password they were handed. Every session starts over. */
  .post("/password", async (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "not_signed_in" }, 401);
    if (!user.mustChangePassword) return c.json({ error: "not_needed" }, 409);
    const parsed = NewPasswordBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
    const db = c.get("db");
    const now = new Date();
    const fresh = await hashPassword(parsed.data.password);
    // If the admin gave them another password meanwhile, that one stands.
    const changed = await db
      .update(schema.users)
      .set({ ...fresh, mustChangePassword: false })
      .where(and(eq(schema.users.id, user.id), eq(schema.users.mustChangePassword, true)))
      .returning({ id: schema.users.id });
    if (!changed.length) return c.json({ error: "not_needed" }, 409);
    await db.delete(schema.sessions).where(eq(schema.sessions.userId, user.id));
    const { token, expiresAt } = await createSession(db, user, now);
    startSession(c, token, expiresAt);
    return c.json({ user: { ...user, mustChangePassword: false } });
  })

  .post("/logout", async (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (token) await deleteSession(c.get("db"), token);
    deleteCookie(c, SESSION_COOKIE, { path: "/" });
    return c.json({ ok: true });
  })

  .get("/me", (c) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "not_signed_in" }, 401);
    return c.json({ user });
  });
