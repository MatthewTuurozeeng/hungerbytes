import { DAILY_MEAL_PLAN_PESEWAS, type CurrentOrder, type Person } from "@hungerbytes/core";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { call, cookieFor, seed, today } from "./helpers";

/** Every student has GH₵ 110.00 a day: it goes down as they spend, and is full again the next day. */
beforeEach(seed);

const req = async (username: string, method: string, path: string, body?: unknown) =>
  call(path, {
    method,
    headers: { "content-type": "application/json", cookie: await cookieFor(username) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const balance = async (u: string) =>
  ((await (await req(u, "GET", "/me/balance")).json()) as { balancePesewas: number })
    .balancePesewas;
const set = (userId: string, pesewas: number, date: string) =>
  env.DB.prepare(
    "UPDATE meal_plan_accounts SET balance_pesewas = ?, balance_date = ? WHERE user_id = ?",
  )
    .bind(pesewas, date, userId)
    .run();
async function spend(u: string, itemId: string) {
  const order = (await (
    await req(u, "POST", "/orders", { items: [{ itemId, qty: 1 }] })
  ).json()) as { order: CurrentOrder };
  expect((await req("ben", "POST", `/counter/orders/${order.order.id}/charge`, {})).status).toBe(
    200,
  );
}

describe("daily Meal Plan", () => {
  it("is GH₵ 110.00", () => expect(DAILY_MEAL_PLAN_PESEWAS).toBe(11000));

  it("an account starts the day full, and only what is spent comes off", async () => {
    await set("u_esi", 11000, today());
    await spend("esi", "jollof");
    expect(await balance("esi")).toBe(9500);
    await spend("esi", "egg");
    expect(await balance("esi")).toBe(9000);
  });

  it("yesterday's leftovers, top-ups and empty plans all become the full amount", async () => {
    for (const left of [0, 250, 40_000]) {
      await set("u_ama", left, "2026-01-01");
      expect(await balance("ama")).toBe(11000);
    }
  });

  it("an empty plan from yesterday can order and pay today, from the full amount", async () => {
    await set("u_kofi", 0, "2026-01-01");
    await spend("kofi", "jollof");
    expect(await balance("kofi")).toBe(9500);
  });

  it("empty today stays empty today", async () => {
    await set("u_kofi", 0, today());
    expect(await balance("kofi")).toBe(0);
    const res = await req("kofi", "POST", "/orders", { items: [{ itemId: "egg", qty: 1 }] });
    expect(await res.json()).toMatchObject({ error: "not_enough_balance", balancePesewas: 0 });
  });

  it("the admin sees today's amount, and a top-up adds to it; staff have none", async () => {
    await set("u_ama", 0, "2026-01-01");
    const { people } = (await (await req("admin", "GET", "/admin/people")).json()) as {
      people: Person[];
    };
    const of = (u: string) => people.find((p) => p.username === u)!.balancePesewas;
    expect([of("ama"), of("ben")]).toEqual([11000, null]);
    await req("admin", "POST", "/admin/people/u_ama/topup", {
      id: crypto.randomUUID(),
      amountPesewas: 500,
    });
    expect(await balance("ama")).toBe(11500);
  });
});
