import type { MenuToday } from "@hungerbytes/core";
import { beforeAll, describe, expect, it } from "vitest";
import { call, connect, cookieFor, seed } from "./helpers";

beforeAll(seed);

const counter = async () =>
  (
    (await (
      await call("/menu/today", { headers: { cookie: await cookieFor("ama") } })
    ).json()) as MenuToday
  ).counter;

describe("counter open or closed (S2, F14)", () => {
  it("is open while a counter screen is connected, and students hear it change", async () => {
    const ama = await connect("ama");
    expect((await counter()).open).toBe(false);

    const ben = await connect("ben");
    await ama.next((m) => m.t === "queue" && m.open);
    expect((await counter()).open).toBe(true);

    // A second counter screen, then the first leaves: still open.
    const ben2 = await connect("ben");
    ben.ws.close(1000);
    await new Promise((r) => setTimeout(r, 100));
    expect((await counter()).open).toBe(true);

    // The last one leaves: closed.
    const before = ama.received.length;
    ben2.ws.close(1000);
    await ama.next((m) => m.t === "queue" && !m.open && ama.received.indexOf(m) >= before);
    expect((await counter()).open).toBe(false);
    ama.ws.close();
  });
});
