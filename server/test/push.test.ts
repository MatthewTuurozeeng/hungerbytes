import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { getHallmark } from "../src/hallmark/Hallmark";
import { fromB64url, isPushEndpoint, vapidJwt, vapidFromEnv } from "../src/push/webpush";
import { call, cookieFor, seed } from "./helpers";

beforeAll(async () => {
  await seed();
  // Any wait at all means the virtual queue, so students wait and are then called.
  await env.DB.prepare("UPDATE settings SET value = '0' WHERE key = 'queueTriggerMinutes'").run();
});

const FCM = "https://fcm.googleapis.com/fcm/send";
const sub = (endpoint: string) => ({ endpoint, keys: { p256dh: "BNc-key", auth: "auth-secret" } });

const subscribe = async (username: string, body: unknown) =>
  call("/push/subscribe", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: await cookieFor(username) },
    body: JSON.stringify(body),
  });

const subscriptions = async () =>
  (
    await env.DB.prepare(
      "SELECT endpoint, user_id AS user FROM push_subscriptions ORDER BY endpoint",
    ).all()
  ).results;

describe("subscribing", () => {
  it("gives browsers the public key", async () => {
    const res = await call("/push/key", { headers: { cookie: await cookieFor("esi") } });
    const { publicKey } = (await res.json()) as { publicKey: string };
    expect(fromB64url(publicKey)).toHaveLength(65);
    expect((await call("/push/key", { headers: { cookie: await cookieFor("ben") } })).status).toBe(
      403,
    );
  });

  it("saves a push service subscription, and refuses any other address", async () => {
    expect((await subscribe("esi", sub(`${FCM}/esi-phone`))).status).toBe(201);
    for (const bad of [
      "https://evil.example/collect",
      "http://fcm.googleapis.com/fcm/send/x",
      "https://fcm.googleapis.com:8443/fcm/send/x",
      "https://fcm.googleapis.com.evil.example/x",
    ]) {
      const res = await subscribe("esi", sub(bad));
      expect(res.status, bad).toBe(400);
    }
    expect(isPushEndpoint("https://web.push.apple.com/QGuQyavXutnMcz")).toBe(true);
    expect(isPushEndpoint("https://wns2-db5p.notify.windows.com/w/?token=x")).toBe(true);
    expect(await subscriptions()).toEqual([{ endpoint: `${FCM}/esi-phone`, user: "u_esi" }]);
  });

  it("a shared browser belongs to whoever subscribed last; unsubscribe removes only your own", async () => {
    await subscribe("kofi", sub(`${FCM}/shared-laptop`));
    await subscribe("ama", sub(`${FCM}/shared-laptop`));
    expect((await subscriptions()).find((s) => s.endpoint === `${FCM}/shared-laptop`)).toEqual({
      endpoint: `${FCM}/shared-laptop`,
      user: "u_ama",
    });
    const unsub = async (username: string) =>
      call("/push/subscribe", {
        method: "DELETE",
        headers: { "content-type": "application/json", cookie: await cookieFor(username) },
        body: JSON.stringify({ endpoint: `${FCM}/shared-laptop` }),
      });
    await unsub("kofi"); // not Kofi's any more: nothing happens
    expect((await subscriptions()).some((s) => s.endpoint === `${FCM}/shared-laptop`)).toBe(true);
    await unsub("ama");
    expect((await subscriptions()).some((s) => s.endpoint === `${FCM}/shared-laptop`)).toBe(false);
  });
});

describe("VAPID", () => {
  it("signs a JWT for the push service's origin that our public key verifies", async () => {
    const keys = vapidFromEnv(env)!;
    const jwt = await vapidJwt(keys, `${FCM}/abc`);
    const [h, c, sig] = jwt.split(".");
    const claims = JSON.parse(new TextDecoder().decode(fromB64url(c!))) as Record<string, unknown>;
    expect(claims).toMatchObject({
      aud: "https://fcm.googleapis.com",
      sub: "https://hungerbytes.test",
    });
    const key = await crypto.subtle.importKey(
      "raw",
      fromB64url(keys.publicKey),
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    const ok = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      fromB64url(sig!),
      new TextEncoder().encode(`${h}.${c}`),
    );
    expect(ok).toBe(true);
  });
});

describe("the come-now push", () => {
  it("goes to the called student's browsers; a gone subscription is deleted", async () => {
    // Esi's phone, and an old browser the push service no longer knows.
    await subscribe("esi", sub(`${FCM}/gone/old-browser`));
    const hallmark = getHallmark(env);

    // Four students ahead of Esi (two are queue fillers without logins).
    await env.DB.batch(
      ["f1", "f2"].flatMap((id) => [
        env.DB.prepare(
          "INSERT INTO users (id, username, display_name, role, password_hash, salt) VALUES (?, ?, ?, 'student', 'x', 'x')",
        ).bind(`u_${id}`, id, id),
        env.DB.prepare(
          "INSERT INTO meal_plan_accounts (user_id, balance_pesewas) VALUES (?, 5000)",
        ).bind(`u_${id}`),
      ]),
    );
    const ahead = [];
    for (const u of ["u_ama", "u_kofi", "u_f1", "u_f2"]) {
      const r = await hallmark.confirmOrder(u, [{ itemId: "egg", qty: 1 }]);
      if (!r.ok) throw new Error(r.error);
      ahead.push(r.order);
    }
    const esi = await hallmark.confirmOrder("u_esi", [{ itemId: "egg", qty: 1 }]);
    expect(esi.ok && esi.order).toMatchObject({ status: "WAITING", ahead: 4 });
    expect(await hallmark.pushLog()).toEqual([]);

    // The counter serves the first: Esi is now 3 ahead and is called.
    await hallmark.charge(ahead[0]!.id, "u_ben", { removeItemIds: [] });

    await expect
      .poll(async () => (await hallmark.pushLog()).filter((p) => p.userId === "u_esi").length)
      .toBe(2);
    const sent = (await hallmark.pushLog()).filter((p) => p.userId === "u_esi");
    // The fake push service checked the VAPID signature (201), and said the old one is gone.
    expect(sent.map((p) => p.status).sort()).toEqual([201, 410]);
    expect(sent.every((p) => p.service === "fcm.googleapis.com")).toBe(true);
    await expect
      .poll(async () => (await subscriptions()).map((s) => s.endpoint))
      .toEqual([`${FCM}/esi-phone`]);

    // Another charge doesn't call or push Esi again.
    await hallmark.charge(ahead[1]!.id, "u_ben", { removeItemIds: [] });
    await new Promise((r) => setTimeout(r, 100));
    expect((await hallmark.pushLog()).filter((p) => p.userId === "u_esi")).toHaveLength(2);
  });
});
