import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import type { TodayCounts, UsageLine } from "../src/admin/health";
import { getHallmark } from "../src/hallmark/Hallmark";
import { call, cookieFor, seed } from "./helpers";

beforeAll(seed);

const as = async (username: string, path: string, method = "GET", body?: unknown) =>
  call(path, {
    method,
    headers: {
      cookie: await cookieFor(username),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

interface Health {
  date: string;
  ok: boolean;
  problems: string[];
  today: TodayCounts;
  open: { waiting: number; called: number };
  soldOut: string[];
  connections: Record<string, number>;
  errors: { count: number; recent: { path: string; message: string }[] };
  usage: Record<string, UsageLine | null>;
}
const health = async () => (await (await as("admin", "/admin/health")).json()) as Health;

describe("GET /api/admin/health", () => {
  it("is for the admin only", async () => {
    expect((await as("ben", "/admin/health")).status).toBe(403);
    expect((await call("/admin/health")).status).toBe(401);
  });

  it("shows today's orders, money, counter time and free-tier estimates", async () => {
    const ama = (await (
      await as("ama", "/orders", "POST", { itemIds: ["jollof", "chicken"] })
    ).json()) as {
      order: { id: string; pin: string };
    };
    await as("kofi", "/orders", "POST", { itemIds: ["egg"] });
    await as("kofi", "/orders/current", "DELETE");
    await as("esi", "/orders", "POST", { itemIds: ["redred"] });

    const typedAt = new Date(Date.now() - 5000).toISOString();
    await as("ben", `/counter/orders/by-pin/${ama.order.pin}?typedAt=${typedAt}`);
    await as("ben", `/counter/orders/${ama.order.id}/charge`, "POST", {});
    await as("ben", `/counter/orders/${ama.order.id}/printed`, "POST");
    await as("ben", "/counter/walkup", "POST", {
      items: [{ itemId: "coke", qty: 2 }],
      paymentMethod: "momo",
    });

    const h = await health();
    expect(h.today).toMatchObject({
      orders: 4,
      byStatus: { PAID: 2, CANCELLED: 1, CALLED: 1 },
      walkups: 1,
      paidPesewas: { mealPlan: 3000, cash: 0, momo: 1600 },
    });
    expect(h.today.counter.charged).toBe(2);
    expect(h.today.counter.averageSecondsAtCounter).toBeGreaterThanOrEqual(5);
    expect(h.open).toEqual({ waiting: 0, called: 1 });
    expect(h.usage.workerRequests).toEqual({
      used: 40,
      limit: 100_000,
      percent: 0,
      estimate: true,
    });
    expect(h.usage.d1RowsWritten).toMatchObject({ used: 32, limit: 100_000 });
    expect(h.errors.count).toBe(0);
    expect(h.ok).toBe(true);
  });

  it("counts server errors, with the last few", async () => {
    await getHallmark(env).recordError({
      at: new Date().toISOString(),
      method: "GET",
      path: "/api/test",
      message: "boom",
    });
    // A real failure: the timing log is gone, so logging a print fails with a 500.
    const paid = await env.DB.prepare("SELECT id FROM orders WHERE status = 'PAID' LIMIT 1").first<{
      id: string;
    }>();
    await env.DB.prepare("DROP TABLE timing_log").run();
    const res = await as("ben", `/counter/orders/${paid!.id}/printed`, "POST");
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "server_error" });

    await expect.poll(async () => (await health()).errors.count).toBe(2);
    const after = await health();
    // The health page itself still answers, and says what is broken.
    expect(after.ok).toBe(false);
    expect(after.problems[0]).toMatch(/^today: .*timing_log/);
    const { recent } = after.errors;
    expect(recent[0]).toMatchObject({ path: `/api/counter/orders/${paid!.id}/printed` });
    expect(recent[1]).toMatchObject({ path: "/api/test", message: "boom" });
  });
});
