import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import app from "../src/index";
import { seed } from "./helpers";

// Its own file, so Hallmark and D1 start fresh. Calls Hallmark directly so the
// three confirms really arrive together (over HTTP they may happen to queue up).
it("three students confirm the last chicken at once: exactly one gets it", async () => {
  await seed();
  await env.DB.prepare("UPDATE daily_stock SET portions_left = 1 WHERE item_id = 'chicken'").run();
  const hallmark = env.HALLMARK.get(env.HALLMARK.newUniqueId());

  const results = await Promise.all(
    ["u_ama", "u_kofi", "u_esi"].map((u) =>
      hallmark.confirmOrder(u, [{ itemId: "chicken", qty: 1 }]),
    ),
  );

  expect(results.filter((r) => r.ok)).toHaveLength(1);
  expect(results.filter((r) => !r.ok)).toEqual([
    { ok: false, error: "sold_out", itemId: "chicken" },
    { ok: false, error: "sold_out", itemId: "chicken" },
  ]);
  const snap = await hallmark.snapshot();
  expect(snap.stock.find((s) => s.id === "chicken")?.left).toBe(0);
  expect(snap.openOrders).toHaveLength(1);
});

it("admin reload picks up a manual fix in D1", async () => {
  const login = async (username: string) => {
    const res = await app.request(
      "http://localhost/api/auth/login",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username, password: "demo1234" }),
      },
      env,
    );
    return (res.headers.get("set-cookie") ?? "").split(";")[0]!;
  };
  const reload = (cookie: string) =>
    app.request(
      "http://localhost/api/admin/live/reload",
      { method: "POST", headers: { cookie } },
      env,
    );

  await env.DB.prepare("UPDATE daily_stock SET portions_left = 7 WHERE item_id = 'egg'").run();
  expect((await reload(await login("akos"))).status).toBe(403);
  const res = await reload(await login("admin"));
  expect(res.status).toBe(200);
  const { snapshot } = (await res.json()) as {
    snapshot: { stock: { id: string; left: number }[] };
  };
  expect(snapshot.stock.find((s) => s.id === "egg")?.left).toBe(7);
});
