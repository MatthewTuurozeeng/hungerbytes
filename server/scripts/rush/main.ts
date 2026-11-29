/**
 * npm run rush: a lunch rush against local or a deployed HungerBytes (F15).
 *
 *   npm run rush                         local (`npm run dev` must be running)
 *   npm run rush -- --fast               10× faster, for a quick local check
 *   npm run rush -- --url https://hungerbytes.<account>.workers.dev --remote
 *
 * 40 students confirm over 2 minutes; a cashier bot charges every 25 s; four
 * students cancel; one never comes. It prints a timeline and checks that:
 *   the queue started at the right time · nobody was called twice · the no-show
 *   expired and its portions came back · no item went below 0 · no order was
 *   charged twice. Exit code 1 if any check fails.
 *
 * The rush students (rush01…rush40) are created in D1 with wrangler, local or
 * --remote, each with GH₵ 50.00. --fast also shortens "release after the
 * alert" to 2 min for the run (and puts it back after), so the no-show expires
 * in time. Run it while the app is in use, as in the showcase: the checks
 * only look at the rush's own students.
 */
import {
  MIN_CHARGES_FOR_MEASURE,
  type CurrentOrder,
  type Live,
  type MenuToday,
  type Settings,
} from "@hungerbytes/core";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hashPassword } from "../../src/auth/password";
import { strongPassword } from "../passwords";
import {
  fmtSec,
  noDoubleCharge,
  noShowReleased,
  nobodyCalledTwice,
  noStockBelowZero,
  queueStartedOnTime,
  type Check,
  type RushOrder,
} from "./checks";
import { Api, LiveSocket } from "./client";

// ---- Options ------------------------------------------------------------------

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1]! : fallback;
};

const BASE = option("url", "http://localhost:8787").replace(/\/$/, "");
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE);
if (!LOCAL && !flag("remote")) {
  console.error("A deployed app needs --remote, so the rush students are created in its database.");
  process.exit(2);
}
const FAST = flag("fast");
const SCALE = FAST ? 0.1 : 1;
const STUDENTS = Number(option("students", "40"));
/** New for every run and never stored: nobody else can sign in as a rush student. */
const PASSWORD = strongPassword();
const STAFF_PASSWORD = process.env.HB_STAFF_PASSWORD ?? "demo1234";
const BALANCE = 5000;

const CONFIRM_WINDOW_MS = 120_000 * SCALE;
const CHARGE_EVERY_MS = 25_000 * SCALE;
const CANCEL_AFTER_MS = 10_000 * SCALE;
/** Every 10th student, from the 7th, changes their mind. */
const CANCELLERS = new Set([6, 16, 26, 36].filter((i) => i < STUDENTS));
/** The 3rd student orders and never comes. */
const NO_SHOW = 2;
/** Give up if the run takes much longer than it should. */
const HARD_LIMIT_MS = FAST ? 6 * 60_000 : 40 * 60_000;

const names = Array.from({ length: STUDENTS }, (_, i) => `rush${String(i + 1).padStart(2, "0")}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---- Timeline -----------------------------------------------------------------

let t0 = Date.now();
const timeline: { at: number; text: string }[] = [];
function log(text: string, at = Date.now()) {
  timeline.push({ at, text });
  if (flag("verbose")) console.log(`${clockOf(at)}  ${text}`);
}
function clockOf(at: number) {
  const s = Math.max(0, Math.round((at - t0) / 1000));
  return `+${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

// ---- Set-up -------------------------------------------------------------------

/** Create the rush students (once) and give each a full balance for this run. */
async function prepareStudents() {
  const { passwordHash, salt } = await hashPassword(PASSWORD);
  const sql = names.flatMap((u, i) => [
    `INSERT INTO users (id, username, display_name, student_id, role, password_hash, salt)
     VALUES ('u_${u}', '${u}', 'Rush Student ${i + 1}', 'R${String(i + 1).padStart(7, "0")}',
             'student', '${passwordHash}', '${salt}')
     ON CONFLICT (id) DO UPDATE SET password_hash = excluded.password_hash, salt = excluded.salt;`,
    `INSERT INTO meal_plan_accounts (user_id, balance_pesewas) VALUES ('u_${u}', ${BALANCE})
     ON CONFLICT (user_id) DO UPDATE SET balance_pesewas = ${BALANCE}, balance_date = date('now');`,
    `DELETE FROM login_attempts WHERE username = 'user:u_${u}';`,
  ]);
  const serverDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
  const file = join(serverDir, ".wrangler", "rush.sql");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, sql.join("\n") + "\n");
  execFileSync(
    "npx",
    [
      "wrangler",
      "d1",
      "execute",
      "hungerbytes",
      LOCAL ? "--local" : "--remote",
      "--file",
      file,
      "--yes",
    ],
    { cwd: serverDir, stdio: "ignore" },
  );
}

interface Student {
  name: string;
  api: Api;
  live: LiveSocket;
  calls: number;
  order: RushOrder | null;
}

// ---- The rush -----------------------------------------------------------------

async function main() {
  console.log(`HungerBytes rush · ${BASE} · ${STUDENTS} students${FAST ? " · fast (10×)" : ""}`);

  const admin = await Api.login(BASE, "admin", STAFF_PASSWORD);
  const settings = (await admin.get<{ settings: Settings }>("/admin/settings")).body.settings;
  const restore = { ...settings };
  if (FAST) {
    await admin.put("/admin/settings", { ...settings, holdAfterCallMinutes: 2 });
    settings.holdAfterCallMinutes = 2;
  }

  const students: Student[] = [];
  const allStock: Extract<Live, { t: "stock" }>["items"][] = [];
  let noShowStock: {
    before?: Extract<Live, { t: "stock" }>["items"];
    after?: Extract<Live, { t: "stock" }>["items"];
  } = {};

  try {
    process.stdout.write("Preparing rush students… ");
    await prepareStudents();
    for (const name of names) {
      const api = await Api.login(BASE, name, PASSWORD);
      // A run that crashed may have left an order open: cancel it first.
      if ((await api.get("/orders/current")).status === 200) await api.del("/orders/current");
      students.push({ name, api, live: await LiveSocket.open(api), calls: 0, order: null });
    }
    const counter = await Api.login(BASE, "ben", STAFF_PASSWORD);
    const counterScreen = await LiveSocket.open(counter); // the counter is open
    console.log("ready.");
    console.log(
      `Settings: queue over ${settings.queueTriggerMinutes} min · come now at ${settings.callAtPeopleLeft} left · ` +
        `release after ${settings.holdMinutes} min or ${settings.holdAfterCallMinutes} min after the alert\n`,
    );

    // Follow every student's own order, as their phone does.
    students[0]!.live.onMessage((m) => m.t === "stock" && allStock.push(m.items));
    students.forEach((s, i) => {
      let lastStock: Extract<Live, { t: "stock" }>["items"] | undefined;
      let stockBeforeLast: typeof lastStock;
      s.live.onMessage((m) => {
        if (m.t === "stock") {
          stockBeforeLast = lastStock;
          lastStock = m.items;
        }
        if (!s.order) return;
        if (m.t === "called") {
          s.calls++;
          s.order.status = "CALLED";
          log(
            `#${s.order.ticket} ${s.name} called: "come now" (${s.order.ahead} were ahead at confirm)`,
          );
        }
        if (m.t === "order" && m.status !== s.order.status) {
          s.order.status = m.status;
          if (m.status === "EXPIRED") {
            log(`#${s.order.ticket} ${s.name} EXPIRED: never came; portions back`);
            if (i === NO_SHOW) noShowStock = { before: stockBeforeLast, after: lastStock };
          }
        }
      });
    });

    t0 = Date.now();
    let queueStarted = false;

    // Students confirm, evenly over the window.
    const confirming = students.map(async (s, i) => {
      await sleep((i * CONFIRM_WINDOW_MS) / STUDENTS);
      const menu = (await s.api.get<MenuToday>("/menu/today")).body;
      const mains = menu.items.filter((d) => d.category === "main" && !d.soldOut && d.left >= 3);
      const drinks = menu.items.filter((d) => d.category === "drink" && !d.soldOut && d.left >= 3);
      for (let attempt = 0; attempt < 3; attempt++) {
        const main = mains[(i + attempt) % mains.length];
        if (!main) break;
        const drink = i % 2 === 0 ? drinks[i % Math.max(1, drinks.length)] : undefined;
        const itemIds =
          drink && main.pricePesewas + drink.pricePesewas <= BALANCE
            ? [main.id, drink.id]
            : [main.id];
        const res = await s.api.post<{ order: CurrentOrder; error?: string }>("/orders", {
          itemIds,
        });
        if (res.status === 409 && res.body.error === "sold_out") continue;
        if (res.status !== 201) {
          log(`${s.name} could not order: ${res.status} ${res.body.error}`);
          return;
        }
        const o = res.body.order;
        s.order = {
          student: s.name,
          id: o.id,
          ticket: o.ticket,
          pin: o.pin,
          items: o.items.map((x) => x.itemId),
          totalPesewas: o.totalPesewas,
          startStatus: o.status,
          ahead: o.ahead,
          waitSec: o.waitSec,
          status: o.status,
          confirmedAt: Date.now(),
          cancelled: false,
          noShow: i === NO_SHOW,
        };
        log(
          `#${o.ticket} ${s.name} confirms ${o.items.map((x) => x.name).join(" + ")} → ${o.status}` +
            ` (${o.ahead} ahead, wait ${fmtSec(o.waitSec)})${i === NO_SHOW ? " · will not come" : ""}`,
        );
        if (o.status === "WAITING" && !queueStarted) {
          queueStarted = true;
          log(
            `▶ Virtual queue starts: wait ${fmtSec(o.waitSec)} is over ${settings.queueTriggerMinutes} min`,
          );
        }
        if (CANCELLERS.has(i)) {
          await sleep(CANCEL_AFTER_MS);
          const c = await s.api.del("/orders/current");
          if (c.status === 200) {
            s.order.cancelled = true;
            s.order.status = "CANCELLED";
            log(`#${o.ticket} ${s.name} cancels`);
          }
        }
        return;
      }
      log(`${s.name} found nothing left to order`);
    });

    // The cashier bot: every 25 s, the next called student who came.
    let charged = 0;
    let doublePress: { first: number; second: number } | null = null;
    const chargeTimes: number[] = [];
    const done = () =>
      students.every(
        (s) =>
          !s.order ||
          s.order.cancelled ||
          s.order.status === "PAID" ||
          (s.order.noShow && s.order.status === "EXPIRED") ||
          s.order.status === "EXPIRED",
      );
    let confirmed = false;
    void Promise.all(confirming).then(() => (confirmed = true));

    while (!(confirmed && done())) {
      if (Date.now() - t0 > HARD_LIMIT_MS) {
        log("✗ Gave up: the rush took far too long");
        break;
      }
      await sleep(CHARGE_EVERY_MS);
      const next = students
        .map((s) => s.order)
        .filter((o): o is RushOrder => !!o && o.status === "CALLED" && !o.noShow && !o.cancelled)
        .sort((a, b) => a.ticket - b.ticket)[0];
      if (!next) continue;

      const typedAt = new Date(Date.now() - 4000).toISOString(); // ~4 s to type the PIN
      const found = await counter.get(
        `/counter/orders/by-pin/${next.pin}?typedAt=${encodeURIComponent(typedAt)}`,
      );
      if (found.status !== 200) {
        log(
          `✗ Counter could not find #${next.ticket}: ${found.status} ${JSON.stringify(found.body)}`,
        );
        next.status = "EXPIRED";
        continue;
      }
      const path = `/counter/orders/${next.id}/charge`;
      if (charged === 4) {
        // Enter pressed twice: two charges at the same moment.
        const [a, b] = await Promise.all([counter.post(path), counter.post(path)]);
        doublePress = { first: a.status, second: b.status };
        log(`#${next.ticket} double press at the counter → ${a.status} and ${b.status}`);
      } else {
        const r = await counter.post(path);
        if (r.status !== 200) {
          log(`✗ Charge of #${next.ticket} failed: ${r.status} ${JSON.stringify(r.body)}`);
          continue;
        }
      }
      await counter.post(`/counter/orders/${next.id}/printed`);
      next.status = "PAID";
      charged++;
      chargeTimes.push(Date.now());
      log(
        `#${next.ticket} ${next.student} charged ${(next.totalPesewas / 100).toFixed(2)} and printed`,
      );
    }

    // ---- Checks -------------------------------------------------------------
    const orders = students.flatMap((s) => (s.order ? [s.order] : []));
    const balances = await Promise.all(
      students.map(async (s) => {
        const end = (await s.api.get<{ balancePesewas: number }>("/me/balance")).body
          .balancePesewas;
        const paid = s.order?.status === "PAID" ? s.order.totalPesewas : 0;
        return { student: s.name, start: BALANCE, end, expected: BALANCE - paid };
      }),
    );
    const noShow = students[NO_SHOW]!.order;
    const others = orders.filter((o) => !o.noShow && !o.cancelled);
    const checks: Check[] = [
      queueStartedOnTime(orders, settings.queueTriggerMinutes),
      nobodyCalledTwice(new Map(students.map((s) => [s.name, s.calls]))),
      noShow
        ? noShowReleased(noShow, noShowStock.before, noShowStock.after)
        : {
            name: "The no-show expired and its portions came back",
            ok: false,
            detail: "the no-show never ordered",
          },
      noStockBelowZero(allStock),
      noDoubleCharge(doublePress, balances),
      {
        name: "Everyone else was served",
        ok: orders.length === STUDENTS && others.every((o) => o.status === "PAID"),
        detail: `${others.filter((o) => o.status === "PAID").length} of ${others.length} paid · ${orders.filter((o) => o.cancelled).length} cancelled · ${orders.length} of ${STUDENTS} ordered`,
      },
    ];

    // ---- Report -------------------------------------------------------------
    if (!flag("verbose")) {
      console.log("Timeline");
      for (const e of timeline) console.log(`  ${clockOf(e.at)}  ${e.text}`);
    }
    const gaps = chargeTimes.slice(1).map((t, i) => (t - chargeTimes[i]!) / 1000);
    const perStudent = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : 0;
    console.log(
      `\nServed ${charged} students in ${fmtSec((Date.now() - t0) / 1000)} · ${perStudent.toFixed(1)} s each at the counter` +
        (charged >= MIN_CHARGES_FOR_MEASURE ? " (the wait estimate now uses this)" : ""),
    );
    console.log("\nChecks");
    for (const c of checks) console.log(`  ${c.ok ? "✓" : "✗"} ${c.name}: ${c.detail}`);
    const failed = checks.filter((c) => !c.ok).length;
    console.log(failed ? `\n${failed} check(s) failed.` : "\nAll checks passed.");
    process.exitCode = failed ? 1 : 0;

    counterScreen.close();
  } finally {
    for (const s of students) {
      s.live.close();
      await s.api.post("/auth/logout").catch(() => undefined);
    }
    if (FAST) await admin.put("/admin/settings", restore);
  }
}

main().catch((e: unknown) => {
  console.error(`\n✗ Rush stopped: ${e instanceof Error ? e.message : String(e)}`);
  // Open sockets and timers would keep Node running: stop now.
  process.exit(1);
});
