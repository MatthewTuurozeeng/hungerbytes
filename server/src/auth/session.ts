/**
 * Sessions (README section 5): a random 32-byte token in an HttpOnly cookie,
 * its SHA-256 hash in the `sessions` table. A stolen database never reveals
 * a usable token.
 */
import type { Role } from "@hungerbytes/core";
import { and, eq, gt, isNull, lte } from "drizzle-orm";
import type { Db } from "../db";
import { schema } from "../db";

export const SESSION_COOKIE = "hb_session";

const DAY = 24 * 60 * 60 * 1000;

function toB64Url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Students stay signed in for 30 days. Counter, kitchen and admin sessions end
 * at the next midnight in Accra (UTC+0), so a shared desktop is signed out overnight.
 */
export function sessionExpiry(role: Role, now: Date): Date {
  if (role === "student") return new Date(now.getTime() + 30 * DAY);
  const midnight = new Date(now);
  midnight.setUTCHours(24, 0, 0, 0);
  return midnight;
}

export async function createSession(
  db: Db,
  user: { id: string; role: Role },
  now = new Date(),
): Promise<{ token: string; expiresAt: Date }> {
  const token = toB64Url(crypto.getRandomValues(new Uint8Array(32)));
  const expiresAt = sessionExpiry(user.role, now);
  // Tidy this user's expired sessions while we are here.
  await db
    .delete(schema.sessions)
    .where(
      and(eq(schema.sessions.userId, user.id), lte(schema.sessions.expiresAt, now.toISOString())),
    );
  await db.insert(schema.sessions).values({
    tokenHash: await sha256Hex(token),
    userId: user.id,
    expiresAt: expiresAt.toISOString(),
  });
  return { token, expiresAt };
}

export interface SessionUser {
  id: string;
  username: string;
  displayName: string;
  studentId: string | null;
  role: Role;
  /** Still has the password they were handed: they can only choose a new one. */
  mustChangePassword: boolean;
}

/** The signed-in user for a token, or null if it is unknown, expired or the account is off. */
export async function findSessionUser(
  db: Db,
  token: string,
  now = new Date(),
): Promise<SessionUser | null> {
  const [row] = await db
    .select({
      id: schema.users.id,
      username: schema.users.username,
      displayName: schema.users.displayName,
      studentId: schema.users.studentId,
      role: schema.users.role,
      mustChangePassword: schema.users.mustChangePassword,
    })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .where(
      and(
        eq(schema.sessions.tokenHash, await sha256Hex(token)),
        gt(schema.sessions.expiresAt, now.toISOString()),
        isNull(schema.users.disabledAt),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function deleteSession(db: Db, token: string): Promise<void> {
  await db.delete(schema.sessions).where(eq(schema.sessions.tokenHash, await sha256Hex(token)));
}
