import type { Person } from "@hungerbytes/core";
import { SIGNED_OUT_CODE } from "@hungerbytes/core";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { easyPassword } from "../src/people/easyPassword";
import { call, connect, cookieFor, seed } from "./helpers";

beforeAll(seed);

const json = (cookie: string, method: string, body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json", cookie },
  body: JSON.stringify(body),
});
const admin = async (method: string, path: string, body: unknown) =>
  call(`/admin/people${path}`, json(await cookieFor("admin"), method, body));
async function login(username: string, password: string) {
  const res = await call("/auth/login", json("", "POST", { username, password }));
  return {
    status: res.status,
    cookie: (res.headers.get("set-cookie") ?? "").split(";")[0]!,
    body: (await res.json()) as { error?: string; user?: { mustChangePassword: boolean } },
  };
}
const get = async (path: string, cookie: string) =>
  (await call(path, { headers: { cookie } })).status;

async function add(username: string, studentId: string) {
  const res = await admin("POST", "", {
    username,
    name: "Test Person",
    role: "student",
    studentId,
  });
  expect(res.status).toBe(201);
  return (await res.json()) as { person: Person; password: string };
}

it("easy passwords are 6 characters of a word, a symbol and a number", () => {
  const made = Array.from({ length: 500 }, easyPassword);
  for (const p of made) expect(p).toMatch(/^[A-Z][aeiou][a-z][#@!?+&][1-9]\d$/);
  expect(new Set(made).size).toBeGreaterThan(480);
});

describe("People", () => {
  it("is for the admin only", async () => {
    for (const u of ["ama", "ben", "akos"]) {
      expect(await get("/admin/people", await cookieFor(u))).toBe(403);
    }
    expect(await get("/admin/people", "")).toBe(401);
  });

  it("a new student can do nothing until they choose a password, then everything", async () => {
    const { person, password } = await add("new.one", "90012027");
    expect(person).toMatchObject({ balancePesewas: 11000, mustChangePassword: true });
    const list = await call("/admin/people", { headers: { cookie: await cookieFor("admin") } });
    const raw = await list.text();
    expect(raw).toContain("new.one");
    expect(raw).not.toMatch(/hash|salt/i);

    const first = await login("90012027", password);
    expect(first.body.user?.mustChangePassword).toBe(true);
    expect(await get("/me/balance", first.cookie)).toBe(403);
    expect(await get("/menu/today", first.cookie)).toBe(403);
    expect(await get("/live", first.cookie)).toBe(403);
    const choose = (p: string) =>
      call("/auth/password", json(first.cookie, "POST", { password: p }));
    expect((await choose("short")).status).toBe(400);
    const chosen = await choose("jollof every day");
    expect(chosen.status).toBe(200);

    expect(await get("/me/balance", first.cookie)).toBe(401); // the old session is over
    const cookie = chosen.headers.get("set-cookie")!.split(";")[0]!;
    expect(await get("/me/balance", cookie)).toBe(200);
    expect((await login("new.one", password)).status).toBe(401);
    expect((await login("new.one", "jollof every day")).body.user?.mustChangePassword).toBe(false);
    // Not a way to change a password later.
    const later = await call("/auth/password", json(cookie, "POST", { password: "another one" }));
    expect(later.status).toBe(409);
    expect((await call("/auth/password", json("", "POST", { password: "x" }))).status).toBe(401);
  });

  it("refuses a username or student ID that is taken, and bad details", async () => {
    const base = { name: "Some One", role: "student", studentId: "90022027" };
    const taken = await admin("POST", "", { ...base, username: "ama" });
    expect([taken.status, await taken.json()]).toEqual([409, { error: "username_taken" }]);
    const id = await admin("POST", "", { ...base, username: "x.y", studentId: "51232026" });
    expect([id.status, await id.json()]).toEqual([409, { error: "student_id_taken" }]);
    expect((await admin("POST", "", { ...base, username: "12345678" })).status).toBe(400);
    expect((await admin("POST", "", { ...base, username: "x.y", role: "counter" })).status).toBe(
      400,
    );
  });

  it("turning an account off signs it out everywhere; on again lets it in", async () => {
    const cookie = await cookieFor("esi");
    const { ws } = await connect("esi");
    const closed = new Promise<number>((r) => ws.addEventListener("close", (e) => r(e.code)));
    expect((await admin("PATCH", "/u_esi", { disabled: true })).status).toBe(200);
    expect(await closed).toBe(SIGNED_OUT_CODE);
    expect(await get("/me/balance", cookie)).toBe(401);
    expect((await login("esi", "demo1234")).body.error).toBe("account_off");
    expect((await login("esi", "wrong")).body.error).toBe("wrong_credentials");
    await admin("PATCH", "/u_esi", { disabled: false });
    expect((await login("esi", "demo1234")).status).toBe(200);
  });

  it("a new password ends sessions and lifts a lock; the admin can't do either to themselves", async () => {
    const cookie = await cookieFor("kofi");
    for (let i = 0; i < 5; i++) await login("kofi", "wrong");
    expect((await login("kofi", "demo1234")).status).toBe(429);
    const { password } = (await (await admin("POST", "/u_kofi/password", {})).json()) as {
      password: string;
    };
    expect(await get("/me/balance", cookie)).toBe(401);
    expect((await login("kofi", password)).body.user?.mustChangePassword).toBe(true);
    expect((await admin("POST", "/u_admin/password", {})).status).toBe(409);
    expect((await admin("PATCH", "/u_admin", { disabled: true })).status).toBe(409);
  });

  it("tops up once however often it is sent, on record, students only", async () => {
    const { person } = await add("top.up", "90032027");
    const id = crypto.randomUUID();
    const send = (body: unknown, who = person.id) => admin("POST", `/${who}/topup`, body);
    for (let i = 0; i < 2; i++) {
      const res = await send({ id, amountPesewas: 1250 });
      expect(((await res.json()) as { person: Person }).person.balancePesewas).toBe(12250);
    }
    expect((await send({ id, amountPesewas: 9000 })).status).toBe(400);
    expect((await send({ id: crypto.randomUUID(), amountPesewas: -500 })).status).toBe(400);
    expect((await send({ id: crypto.randomUUID(), amountPesewas: 500 }, "u_ben")).status).toBe(409);
    expect((await send({ id: crypto.randomUUID(), amountPesewas: 500 }, "nobody")).status).toBe(
      404,
    );
    const { results } = await env.DB.prepare("SELECT * FROM meal_plan_topups").all();
    expect(results).toMatchObject([{ amount_pesewas: 1250, admin_user_id: "u_admin" }]);
  });
});
