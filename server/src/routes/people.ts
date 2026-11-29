import { PersonBody, PersonPatchBody, TopUpBody, type Person } from "@hungerbytes/core";
import { asc, eq, or, sql } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { hashPassword } from "../auth/password";
import { accraDate, schema, type Db } from "../db";
import type { AppEnv } from "../env";
import { getHallmark } from "../hallmark/Hallmark";
import { balanceOn } from "../mealplan/SimulatedMealPlan";
import { easyPassword } from "../people/easyPassword";

const u = schema.users;
const accounts = schema.mealPlanAccounts;

const select = (db: Db) =>
  db
    .select({
      id: u.id,
      username: u.username,
      name: u.displayName,
      studentId: u.studentId,
      role: u.role,
      disabledAt: u.disabledAt,
      mustChangePassword: u.mustChangePassword,
      // No account (staff) stays null, not the daily amount.
      balancePesewas: sql<
        number | null
      >`CASE WHEN ${accounts.userId} IS NULL THEN NULL ELSE ${balanceOn(accraDate())} END`,
    })
    .from(u)
    .leftJoin(accounts, eq(accounts.userId, u.id));

type Row = Awaited<ReturnType<typeof select>>[number];
const toPerson = ({ disabledAt, ...row }: Row): Person => ({
  ...row,
  disabled: disabledAt !== null,
});

async function person(db: Db, id: string): Promise<Person | null> {
  const [row] = await select(db).where(eq(u.id, id));
  return row ? toPerson(row) : null;
}

/** Sign someone out everywhere: their sessions, and any screen open now. */
async function signOut(c: Context<AppEnv>, id: string) {
  await c.get("db").delete(schema.sessions).where(eq(schema.sessions.userId, id));
  await getHallmark(c.env).disconnectUser(id);
}

/** Accounts (A1 · People). Behind requireRole("admin") with the rest of /admin. */
export const people = new Hono<AppEnv>()
  .get("/", async (c) => {
    const rows = await select(c.get("db")).orderBy(asc(u.role), asc(u.displayName));
    return c.json({ people: rows.map(toPerson) });
  })

  /** Add someone. Their password is in this answer only; a hash is all that is kept. */
  .post("/", async (c) => {
    const parsed = PersonBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json(
        { error: "invalid_request", issues: parsed.error.issues.map((i) => i.message) },
        400,
      );
    }
    const p = parsed.data;
    const db = c.get("db");
    const [taken] = await db
      .select({ username: u.username })
      .from(u)
      .where(
        or(eq(u.username, p.username), p.studentId ? eq(u.studentId, p.studentId) : undefined),
      );
    if (taken) {
      return c.json(
        { error: taken.username === p.username ? "username_taken" : "student_id_taken" },
        409,
      );
    }
    const id = `u_${crypto.randomUUID()}`;
    const password = easyPassword();
    const user = db.insert(u).values({
      id,
      username: p.username,
      displayName: p.name,
      studentId: p.studentId,
      role: p.role,
      mustChangePassword: true,
      ...(await hashPassword(password)),
    });
    if (p.role === "student") {
      await db.batch([user, db.insert(accounts).values({ userId: id, balanceDate: accraDate() })]);
    } else await user;
    return c.json({ person: await person(db, id), password }, 201);
  })

  /** A new password for someone who forgot theirs. It also lifts a login lock. */
  .post("/:id/password", async (c) => {
    const id = c.req.param("id");
    if (id === c.get("user")!.id) return c.json({ error: "own_account" }, 409);
    const db = c.get("db");
    if (!(await person(db, id))) return c.json({ error: "unknown_person" }, 404);
    const password = easyPassword();
    await db.batch([
      db
        .update(u)
        .set({ ...(await hashPassword(password)), mustChangePassword: true })
        .where(eq(u.id, id)),
      db.delete(schema.loginAttempts).where(eq(schema.loginAttempts.username, `user:${id}`)),
    ]);
    await signOut(c, id);
    return c.json({ person: await person(db, id), password });
  })

  /** Turn an account off or on. Not your own, so there is always an admin left. */
  .patch("/:id", async (c) => {
    const parsed = PersonPatchBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
    const id = c.req.param("id");
    if (id === c.get("user")!.id) return c.json({ error: "own_account" }, 409);
    const db = c.get("db");
    if (!(await person(db, id))) return c.json({ error: "unknown_person" }, 404);
    const { disabled } = parsed.data;
    await db
      .update(u)
      .set({ disabledAt: disabled ? new Date().toISOString() : null })
      .where(eq(u.id, id));
    if (disabled) await signOut(c, id);
    return c.json({ person: await person(db, id) });
  })

  /** Add money to a student's Meal Plan for today, on record. The same top-up sent twice counts once. */
  .post("/:id/topup", async (c) => {
    const parsed = TopUpBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
    const { id: topupId, amountPesewas } = parsed.data;
    const id = c.req.param("id");
    const db = c.get("db");
    const before = await person(db, id);
    if (!before) return c.json({ error: "unknown_person" }, 404);
    if (before.balancePesewas === null) return c.json({ error: "no_meal_plan" }, 409);
    const topups = schema.mealPlanTopups;
    const today = accraDate();
    try {
      await db.batch([
        db
          .insert(topups)
          .values({ id: topupId, userId: id, amountPesewas, adminUserId: c.get("user")!.id }),
        db
          .update(accounts)
          .set({ balancePesewas: sql`${balanceOn(today)} + ${amountPesewas}`, balanceDate: today })
          .where(eq(accounts.userId, id)),
      ]);
    } catch (e) {
      // Already added: the batch failed as one, so nothing was added again.
      const [done] = await db.select().from(topups).where(eq(topups.id, topupId));
      if (!done) throw e;
      if (done.userId !== id || done.amountPesewas !== amountPesewas) {
        return c.json({ error: "invalid_request" }, 400);
      }
    }
    return c.json({ person: await person(db, id) });
  });
