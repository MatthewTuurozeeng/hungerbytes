# HungerBytes

**Order online, get a PIN, pay at the counter.**
A web app that cuts the lunch queue at Hallmark Cafeteria for Meal Plan students, and gives the counter, the kitchen and the admin the live information they need to serve them.

Team HungerBytes · CS 314 Human-Computer Interaction · Ashesi University

---

## Contents

1. [What we are building](#1-what-we-are-building)
2. [How it works, end to end](#2-how-it-works-end-to-end)
3. [Tech stack and why](#3-tech-stack-and-why)
4. [Repository structure](#4-repository-structure)
5. [Roles and access control](#5-roles-and-access-control)
6. [The queue](#6-the-queue)
7. [Data model](#7-data-model)
8. [API and live messages](#8-api-and-live-messages)
9. [Getting started](#9-getting-started)
10. [Build plan, feature by feature](#10-build-plan-feature-by-feature)
11. [Testing](#11-testing)
12. [Deployment](#12-deployment)
13. [Staying inside the free tier](#13-staying-inside-the-free-tier)
14. [Showcase script](#14-showcase-script)
15. [Conventions](#15-conventions)

---

## 1. What we are building

Students wait 10 to 20 minutes after paying at Hallmark, find wrong orders at collection, guess their Meal Plan balance, and see food run out mid-rush. HungerBytes moves ordering to the phone and keeps the counter exactly as it is today: the same desktop, the same printer, the same coupon.

**In scope for this build (everything runs without any outside system):**

| Who | Screens | What they can do |
|---|---|---|
| Meal Plan student | S1–S8, S5b | Log in, see balance and today's menu, order only what they can afford and what is in stock, get a 5-digit PIN, edit or cancel, wait in a virtual queue, get a "come now" alert |
| Counter staff | C1–C5 | Type the PIN, check name and items, charge the Meal Plan, print the coupon, reprint, handle errors, take walk-up orders |
| Kitchen lead | K1 | See portions left, add a pan (+20 or a typed number), mark sold out, undo |
| Admin | A1 | Change queue and expiry settings, manage the menu, export the timing log |

**Simulated on purpose:** the Meal Plan balance and student accounts live in our own database behind one `MealPlanService`, so the app behaves like the real thing and could be connected to a real system later without changing any screen.

**Agreed design rules (from our edge-case review and heuristic evaluation):**

- Pay at the counter, not in the app. The balance is checked when ordering and again at the counter.
- One-time 5-digit PIN, shown as `482 19`. Editing keeps the same PIN and queue place.
- Students choose how many portions of each dish: two balls of fufu, a second chicken thigh, three bottles of water. At most 10 of one dish per order (`MAX_PER_ITEM` in `packages/core`), and never more than are left. Stock goes down by that many when an order is confirmed and comes back when it is cancelled or expires. (This replaced "one standard portion per item": instead of a server quietly giving a second piece, the student orders it and the kitchen's count stays right; the kitchen lead corrects the count on K1 whenever it drifts.)
- Unscanned orders expire 45 minutes after confirming, or 15 minutes after the "come now" alert, whichever comes first.
- The virtual queue starts only when the estimated wait is over 5 minutes. "Come now" is sent at 3 people left. Both numbers are admin settings.
- A charge can never happen twice for the same order.
- Heuristic evaluation fixes are built in from the start (see F6, F7, F8, F10, F12).

---

## 2. How it works, end to end

```
STUDENT (phone)                 HALLMARK (one live coordinator)            STAFF
─────────────────               ───────────────────────────────            ─────
S1 log in ─────────────────────► session, role = student
S2/S3 see menu ◄─────────────── menu + portions left (live)  ◄──────────── K1 kitchen: +20, sold out
add items (balance checked)
S4 confirm ────────────────────► hold food, take portions,
                                 give PIN 482 19 + ticket #27
S5 PIN shown ◄────────────────── estimated wait > 5 min?
                                 ├─ no  → status CALLED ("come now")
                                 └─ yes → status WAITING
S7 "7 ahead" ◄────────────────── every charge / cancel / expiry:
                                 recount, send new positions,
S8 "come now" alert ◄─────────── call anyone with ≤ 3 ahead
walk to counter ───────────────────────────────────────────────────────► C1 type PIN
                                 find order, re-check balance ◄────────── C2 check name + items
                                 charge once (order ID)  ◄─────────────── Enter
                                 order PAID, queue shrinks ──────────────► C3 coupon prints
collect food with coupon
```

---

## 3. Tech stack and why

Everything is free, needs no credit card, and does not go to sleep when traffic stops.

| Layer | Choice | Why it fits HungerBytes |
|---|---|---|
| Front end | **React + Vite + TypeScript**, Tailwind CSS v4, installable PWA | Every screen is behind a login, so server rendering adds nothing. A Vite build is static files, which Cloudflare serves free and unlimited. |
| API | **Hono** on **Cloudflare Workers** | Small, fast, built for Workers. Workers never sleep, so the first student at 12:00 is not slowed by a cold server. |
| Live state | **One Cloudflare Durable Object, `Hallmark`** | A single coordinator that handles every order, charge and stock change one at a time. Two students cannot get the last chicken; two orders cannot get the same PIN. Holds the WebSocket connections and the expiry alarms. |
| Database | **Cloudflare D1** (SQLite) + **Drizzle ORM** | Users, menu, orders, settings and the timing log. Typed queries and versioned migrations. 7 days of point-in-time recovery on the free plan. |
| Rules | **`packages/core`**, plain TypeScript + **Zod** | Every business rule as a pure function, shared by the API and the app, testable in milliseconds. |
| Alerts | **Web Push** (service worker) + live WebSocket | Free. SMS would cost money per message. |
| Printing | Browser `window.print()` with an 80 mm coupon layout | Uses the printer the counter already has. |
| Tests | **Vitest** (rules, API), **Playwright** (end to end) | Free and fast; run locally, or in CI on demand. |
| Tooling | **npm** workspaces, **Wrangler**, GitHub Actions | Wrangler runs Workers, D1 and the Durable Object locally, so we develop without using the daily free limits. |

---

## 4. Repository structure

```
hungerbytes/
├─ packages/
│  └─ core/                 # the rules of HungerBytes: no Cloudflare, no React
│     ├─ src/
│     │  ├─ order.ts        # statuses and allowed moves
│     │  ├─ pin.ts          # unique 5-digit PIN, "482 19" formatting
│     │  ├─ stock.ts        # take / return portions (one entry per portion), sold-out logic
│     │  ├─ balance.ts      # affordability, "GH₵ X left"
│     │  ├─ queue.ts        # people ahead, service time, trigger, who to call
│     │  ├─ expiry.ts       # 45 min / 15 min-after-call deadlines
│     │  ├─ schemas.ts      # Zod request/response shapes
│     │  └─ types.ts
│     └─ test/              # Vitest: one file per rule file
├─ server/                  # backend: Cloudflare Worker (serves the API and the built web app)
│  ├─ src/
│  │  ├─ index.ts           # Hono app, route mounting, static assets
│  │  ├─ routes/            # auth, menu, orders, counter, kitchen, admin, push, live
│  │  ├─ middleware/        # session(), requireRole()
│  │  ├─ hallmark/          # Hallmark Durable Object (live state, WebSockets, alarms)
│  │  ├─ mealplan/          # MealPlanService interface + SimulatedMealPlan
│  │  ├─ push/              # VAPID signing and sending
│  │  └─ db/                # Drizzle schema, queries
│  ├─ drizzle/              # generated SQL migrations
│  ├─ seed/                 # demo users, menu, balances
│  └─ wrangler.jsonc
├─ client/                  # frontend: React + Vite
│  ├─ public/               # manifest.webmanifest, icons, sw.js
│  └─ src/
│     ├─ main.tsx, router.tsx
│     ├─ ui/                # shared components and theme (from the design folder)
│     ├─ lib/               # api client, session hook, live socket, push, print
│     └─ roles/
│        ├─ student/        # S1–S8, S5b
│        ├─ counter/        # C1–C5, keyboard shortcuts, coupon layout
│        ├─ kitchen/        # K1
│        └─ admin/          # A1
├─ e2e/                     # Playwright tests and the rush simulator
├─ .github/workflows/ci.yml
└─ README.md
```

**Rule of thumb:** if it is a decision about cafeterias (who is ahead, what expires, what can be afforded), it goes in `packages/core`. If it is about HTTP, storage or screens, it goes in `client/` (screens) or `server/` (HTTP, storage).

---

## 5. Roles and access control

**The user never chooses a role. The account carries it.** There is one login page (username and password) with no role picker.

| Layer | What it does | Where |
|---|---|---|
| 1. Account | `users.role` is `student`, `counter`, `kitchen` or `admin`. Staff accounts are seeded or created by an admin only. | D1 |
| 2. Login | Checks the password hash, creates a session, sets an `HttpOnly; Secure; SameSite=Lax` cookie, returns the role. | `routes/auth.ts` |
| 3. Redirect | Sends each role to its home: `/`, `/counter`, `/kitchen`, `/admin`. | `client/src/router.tsx` |
| 4. Route guard | A student who types `/counter` is sent back to `/`. Each role's screens are a separate lazy-loaded chunk, so students never download staff code. | `RequireRole` component |
| 5. Server check | **The real protection.** Every staff endpoint runs `requireRole(...)`. Wrong role returns `403`, whatever the browser shows. | `middleware/requireRole.ts` |
| 6. Own data only | Student endpoints read the user ID from the session, never from the URL or body. | all student routes |

```ts
// server/src/middleware/requireRole.ts
export const requireRole = (...roles: Role[]) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const user = c.get("user");
    if (!user) return c.json({ error: "not_signed_in" }, 401);
    if (!roles.includes(user.role)) return c.json({ error: "forbidden" }, 403);
    await next();
  });

app.post("/api/counter/charge", requireRole("counter"), charge);
```

```tsx
// client/src/router.tsx
const Counter = lazy(() => import("./roles/counter"));
<Route path="/counter/*" element={<RequireRole role="counter"><Counter /></RequireRole>} />
```

**Passwords:** hash with PBKDF2 (SHA-256) through the Web Crypto API that Workers provide, with a per-user salt. Never store plain passwords, even for demo accounts. Workers on the free plan have a short CPU budget per request, so measure the login request in `wrangler dev` and pick the highest iteration count that stays comfortably inside it.

**Sessions:** a random 32-byte token in the cookie, its SHA-256 hash in the `sessions` table. Student sessions last 30 days. Counter, kitchen and admin sessions end at midnight, and C1, K1 and A1 have a Log out button.

---

## 6. The queue

The `Hallmark` Durable Object owns the queue. Every change goes through it, one at a time.

**Definitions**

- Every confirmed order gets a **ticket** for the day: 1, 2, 3… in confirmation order. Separate from the PIN.
- An order is **in the queue** from confirmation until it is **charged**, **cancelled** or **expired**.
- **People ahead** = orders in the queue with a lower ticket.
- **Service time** = average gap between the last 10 charges, ignoring gaps over 3 minutes (counter breaks). Until 6 charges have happened that day, use the default (30 s, to be replaced by our Hallmark baseline timing).
- **Estimated wait** = people ahead × service time.

**When an order is confirmed**

- Estimated wait ≤ `queueTriggerMinutes` (default 5) → status `CALLED`: come now.
- Otherwise → status `WAITING`: show S7 with the live position.

**When the queue gets shorter** (a charge, a cancel or an expiry), the Durable Object:

1. recounts people ahead for every waiting order,
2. sends each connected student their new position over the WebSocket,
3. moves every `WAITING` order with ≤ `callAtPeopleLeft` (default 3) ahead to `CALLED`, sends the push alert, and sets its 15-minute hold alarm.

There is no polling. Expiry is the only time-based event, and it uses Durable Object **alarms**.

**Out-of-order arrivals:** the counter serves by PIN, not by ticket. If ticket 30 is charged before ticket 28, ticket 30 leaves the queue and everyone behind it moves up. Ticket 28 keeps its place.

**Order statuses**

```
           confirm (short wait)
     ┌──────────────────────────────┐
     │                              ▼
  confirm ──► WAITING ──(≤3 ahead)──► CALLED ──(charged)──► PAID ──(coupon handed)──► COLLECTED
                 │                    │
                 ├─(cancel)─► CANCELLED
                 ├─(45 min)─► EXPIRED  ├─(cancel)─► CANCELLED
                                       └─(15 min after call, or 45 min total)─► EXPIRED
```

CANCELLED and EXPIRED return the order's portions to stock.

---

## 7. Data model

**D1 (permanent records)**

| Table | Key columns |
|---|---|
| `users` | id, username, display_name, student_id (nullable), role, password_hash, salt, created_at, must_change_password, disabled_at; student_id **unique** |
| `sessions` | token_hash, user_id, expires_at |
| `meal_plan_accounts` | user_id, balance_pesewas, balance_date. Every student has GH₵ 110.00 a day (`DAILY_MEAL_PLAN_PESEWAS` in core): the balance is what is left on `balance_date`, and on any later day it is the full amount again. Nothing is carried over |
| `meal_plan_topups` | id, user_id, amount_pesewas, admin_user_id, created_at |
| `meal_plan_charges` | id, user_id, order_id **unique**, amount_pesewas, created_at |
| `menu_items` | id, name, price_pesewas, active, sort, starting_portions, category (`main`, `side`, `drink`), description, image_version (0 = no photo: the app draws the dish) |
| `menu_images` | item_id, content_type, data (base64 JPEG/PNG/WebP, at most 512 KB; the kitchen tablet shrinks photos to 640 × 640 first), updated_at. One photo per dish, stored in D1 itself (no file storage). The demo dishes' photos are in `server/seed/photos/<item id>.jpg` and loaded by the seed |
| `daily_stock` | date, item_id, portions_left, sold_out |
| `orders` | id, date, ticket, pin, user_id (nullable for walk-up), status, total_pesewas, confirmed_at, called_at, paid_at, cancelled_at, expired_at, payment_method, difference_pesewas, difference_method (cash/MoMo top-up when the balance was too low); `(date, pin)` and `(date, ticket)` **unique** |
| `order_items` | order_id, item_id, qty (portions, 1–10 for Meal Plan orders; walk-ups up to 20), price_pesewas (for one portion) |
| `settings` | key, value (`queueTriggerMinutes`, `callAtPeopleLeft`, `holdMinutes`, `holdAfterCallMinutes`, `defaultServiceSeconds`) |
| `push_subscriptions` | user_id, endpoint, p256dh, auth, created_at |
| `timing_log` | id, order_id, event (`pin_typed`, `found`, `charged`, `printed`, `reprinted`), at, counter_user_id |

**Money is stored as whole pesewas (integers)**, never floating point. GH₵ 15.00 = `1500`.

**Durable Object storage (live state for today):** open orders (ticket, PIN, status, items, deadlines), stock counts, recent charge timestamps, and the PINs in use today. It writes through to D1 on every status change, so D1 is always the record of truth for history and exports.

---

## 8. API and live messages

All routes are under `/api`. Requests and responses are validated with the Zod schemas in `packages/core`.

| Method and path | Role | Purpose |
|---|---|---|
| `POST /auth/login` · `POST /auth/logout` · `GET /auth/me` | any | Session |
| `POST /auth/password` | any, first login only | Replace the password they were handed. Until then every other route answers 403 `must_change_password` |
| `GET /menu/today` | student, counter | Items, prices, portions left, sold out |
| `GET /me/balance` | student | Today's balance |
| `POST /orders` | student | Confirm an order, `{ items: [{ itemId, qty }] }`, each dish once with its portions → PIN, ticket, status, deadline. The older `{ itemIds }` (one portion each) is still read, for a phone running an earlier version of the app |
| `GET /orders/current` | student | The student's open order |
| `PATCH /orders/current` | student | Edit items and quantities, same body as `POST /orders` (same PIN and ticket) |
| `DELETE /orders/current` | student | Cancel |
| `GET /counter/orders/by-pin/:pin` | counter | Find order + live balance re-check |
| `GET /counter/orders/search?name=` | counter | Find by name (F3) |
| `GET /orders/history?before=` · `GET /orders/history/:id` | student | The student's own orders, newest first, 20 a page (`nextBefore` asks for the next); one order. Items, total, status and how it was paid (F16) |
| `GET /counter/history?date=YYYY-MM-DD` | counter | A day's paid orders (today by default), last paid first: student or walk-up, items, total, payment method, any difference by cash or MoMo, who charged it; and the day's totals by Meal Plan, cash and MoMo (F16) |
| `PUT /counter/orders/:id/items` | counter | C2 · Edit order: the student at the desk adds or changes items or quantities; same body as `POST /orders`. Stock is taken and returned, the student's phone is updated, the balance is not checked (C2 takes any difference by cash/MoMo) |
| `POST /counter/orders/:id/charge` | counter | Charge once (idempotent on order ID) + timing log; can remove items or take the difference by cash/MoMo when the balance is too low |
| `POST /counter/orders/:id/printed` · `POST /counter/orders/:id/reprint` | counter | Log the coupon print / a reprint |
| `POST /counter/walkup` | counter | Walk-up order + payment method |
| `GET /kitchen/stock` · `POST /kitchen/stock/:itemId` | kitchen | Read stock; add portions, take portions off (−1), set count, sold out, undo |
| `POST /kitchen/menu` · `PUT /kitchen/menu/:itemId/photo` | kitchen | Add a dish or drink, on sale from today; upload a dish photo (the image as the body) |
| `GET /images/menu/:itemId?v=` | public | A dish photo, cached for a year (the version changes with each new photo) |
| `GET /admin/settings` · `PUT /admin/settings` | admin | Queue and expiry settings |
| `GET/POST/PATCH /admin/menu` | admin | Manage menu |
| `GET/POST /admin/people` · `PATCH /admin/people/:id` · `POST /admin/people/:id/password` · `POST /admin/people/:id/topup` | admin | Accounts: list, add (the password is in the answer once), turn off or on, give a new password, top up a Meal Plan for that day |
| `GET /admin/timing-log.csv?date=` | admin | Export |
| `GET /admin/health` | admin | Today's orders, money and seconds at the counter; open orders, sold-out dishes, connections; server errors today (with the last 20); free-tier usage estimates; `ok: false` with `problems` when part of it can't be read |
| `GET /admin/live` · `POST /admin/live/notice` · `POST /admin/live/reload` | admin | Who is connected and Hallmark's view of today; send a notice to every screen (live check); make Hallmark re-read today from D1 after a manual fix or restore |
| `GET /push/key` · `POST /push/subscribe` · `DELETE /push/subscribe` | student | The VAPID public key; save or remove this browser's push subscription (push services only: FCM, Apple, Mozilla, Windows) |
| `GET /live` (WebSocket upgrade) | any signed-in | Live updates, filtered by role |

**Live messages (server → client, JSON)**

```ts
type Live =
  | { t: "order"; status: OrderStatus; ahead: number; waitSec: number; deadline: string;
      items?: OrderItem[]; totalPesewas?: number }                                       // student, own order only; items while open (the counter may change them)
  | { t: "called"; pin: string; deadline: string }                                       // student
  | { t: "stock"; items: { id: string; left: number; soldOut: boolean }[] }              // everyone
  | { t: "counter"; waiting: number; called: number }                                    // counter, kitchen
  | { t: "menu" }                                                                         // everyone: a dish or photo was added; load the menu again
  | { t: "queue"; ahead: number; waitSec: number }                                      // students: wait if ordering now (S2)
  | { t: "notice"; text: string };                                                       // everyone
```

---

## 9. Getting started

**You need:** Node.js 20+ (comes with npm), a free Cloudflare account, Git.

```bash
git clone <repo-url> hungerbytes && cd hungerbytes
npm install

# create the local database and load demo data
npm run db:migrate:local -w server
npm run db:seed:local -w server

# run everything locally (API + Durable Object + D1 + web app)
npm run dev
```

`npm run dev` runs Vite for the app and `wrangler dev` for the API, with Vite proxying `/api` to Wrangler. Open http://localhost:5173.

**Dish photos.** When the kitchen (K1) or admin uploads a photo, the tablet crops it to a 640 × 640 JPEG and sends it to the API, which keeps it in the D1 table `menu_images` (base64, one row per dish) and adds 1 to the dish's `image_version`. The app shows it from `/api/images/menu/<id>?v=<version>`, and every phone gets it at once through the live socket. Locally that database is a file under `server/.wrangler/state/`; deployed, it is the D1 database on Cloudflare. The photos of the demo menu are kept in git, in `server/seed/photos/<item id>.jpg` (480 × 480): `db:seed:local` / `db:seed:remote` load them for any dish that has no photo yet, and never replace one the kitchen has taken. To change a demo photo for good, replace its file there.

**Tests have their own database.** `npm run e2e` starts its own app on ports 5174 and 8788, with its own database in `server/.wrangler/e2e/`, and you can keep `npm run dev` running meanwhile. The tests reset orders, stock and photos as they go, and never touch the dishes, photos or orders you entered on 5173.

**Demo accounts (local seed data only)**

On your machine every demo account's password is `demo1234`. The deployed app never uses it: `db:seed:remote` gives its accounts a random password (see section 12).

| Username | Password | Role | Balance |
|---|---|---|---|
| `ama` | `demo1234` | student | GH₵ 110.00 a day |
| `kofi` | `demo1234` | student | GH₵ 110.00 a day |
| `esi` | `demo1234` | student | GH₵ 110.00 a day |
| `ben` | `demo1234` | counter | – |
| `akos` | `demo1234` | kitchen | – |
| `admin` | `demo1234` | admin | – |

**Menu seed:** Jollof rice 15.00, Fried chicken 15.00, Fried fish 20.00, Boiled egg 5.00, Waakye 18.00, Banku 50.00, each with 30 portions.

**`server/wrangler.jsonc` (outline)**

```jsonc
{
  "name": "hungerbytes",
  "main": "src/index.ts",
  "compatibility_date": "<today>",
  "assets": {
    "directory": "../client/dist",
    "not_found_handling": "single-page-application",
    "run_worker_first": ["/api/*"]
  },
  "d1_databases": [
    { "binding": "DB", "database_name": "hungerbytes", "database_id": "<from wrangler d1 create>", "migrations_dir": "drizzle" }
  ],
  "durable_objects": { "bindings": [{ "name": "HALLMARK", "class_name": "Hallmark" }] },
  "migrations": [{ "tag": "v1", "new_sqlite_classes": ["Hallmark"] }],
  "vars": { "VAPID_PUBLIC_KEY": "<public key>" }
  // VAPID_PRIVATE_KEY and SESSION_SECRET are secrets: `wrangler secret put ...`
}
```

**Useful scripts**

| Command | What it does |
|---|---|
| `npm run dev` | Run the whole app locally |
| `npm run dev:client` | Run only the frontend (Vite, port 5173) |
| `npm run dev:server` | Run only the backend (Wrangler, port 8787) |
| `npm test` | Vitest for `core` and `api` |
| `npm run e2e` | Playwright end-to-end tests (their own app on 5174/8788 and database in `server/.wrangler/e2e`) |
| `npm run rush` | Run the lunch-rush simulator against local (`npm run dev` running); about 16 minutes |
| `npm run rush -- --fast` | The same rush 10× faster (about 2 minutes), for a quick check |
| `npm run rush -- --url https://… --remote` | The rush against a deployed app |
| `npm run people -- --remote people/roster.csv` | Create an account for everyone in a CSV (`--check` only checks it; `--local` for the local database) |
| `npm run backup` | Export the deployed database to `backups/` (`-- --local` for the local one) |
| `npm run db:generate -w server` | Generate a migration from the Drizzle schema |
| `npm run db:migrate:local -w server` / `db:migrate:remote` | Apply migrations |
| `npm run db:seed:local -w server` / `db:seed:remote` | Load demo data and the dish photos in `server/seed/photos` (safe to rerun; only adds what is missing) |
| `npm run db:query:local -w server "SELECT …"` | Run SQL against the local database |
| `npm run deploy` | Build the web app and deploy the Worker |

---

## 10. Build plan, feature by feature

Build in this order. Each feature ends with something you can click through and a test that proves it. **Do not start a feature until the one it depends on passes its "done when".**

**Priority:** F0–F9 are the core demo. F10–F13 complete the system. F14–F15 make it production-ready and showable. F16 adds order history.

---

### F0 · Project skeleton and pipeline

**Goal:** an empty app that builds, tests and deploys, so every later feature ships the same way.

- Set up npm workspaces with `packages/core`, `server`, `client`, TypeScript strict mode, ESLint, Prettier.
- Scaffold Vite + React + Tailwind v4 in `client`; add the shared `ui/` components and theme from the design folder.
- Scaffold the Hono Worker in `server` serving `/api/health` and the built web app.
- Create the D1 database (`wrangler d1 create hungerbytes`) and add the binding.
- GitHub Actions: install, typecheck, lint, test on every push to `main`.
- First deploy to `hungerbytes.<account>.workers.dev`.

**Done when:** the deployed URL shows a placeholder page and `/api/health` returns `{ ok: true }`; CI is green on `main`.

---

### F1 · Core rules (`packages/core`)

**Goal:** every rule of HungerBytes, written once and tested before any screen exists.

- `order.ts`: statuses and a `canMove(from, to)` table matching section 6.
- `pin.ts`: generate a 5-digit PIN not in today's used set; format as `482 19`; reject easily confused PINs such as `00000`.
- `balance.ts`: `canAfford(balance, cart, item)` (one more portion), `remaining(balance, cart)`; cart lines carry `qty`.
- `stock.ts`: `take(stock, portions)` fails if any item is sold out or runs out; `release(stock, portions)`. `order.portions(items)` turns 2 × fufu into `["fufu", "fufu"]`, and `diffItems` compares portion lists, so going from 1 to 3 fufu takes two.
- `queue.ts`: `peopleAhead`, `serviceSeconds`, `estimatedWait`, `startStatus`, `whoToCall`.
- `expiry.ts`: `deadlineFor(order, settings)`: 45 min after confirm, or 15 min after call, whichever is earlier.
- `schemas.ts`: Zod schemas for every API body.

**Done when:** Vitest covers at least:
- Ama (GH₵ 30) adds jollof + chicken, then cannot add an egg.
- Two balls of fufu count twice in the total; a quantity of 0, 1.5 or 11 is refused.
- Editing an order keeps its PIN and ticket.
- The 6th order cannot take the last of 5 chickens.
- 12 ahead × 30 s = 6 min → `WAITING`; 9 ahead × 30 s → `CALLED`.
- An order called at 12:20 and confirmed at 12:00 expires at 12:35, not 12:45.

---

### F2 · Database and seed data

**Goal:** the tables from section 7 and realistic demo data.

- Drizzle schema in `server/src/db/schema.ts`; generate and apply migrations locally and remotely.
- Seed script: demo users with hashed passwords, balances, menu, today's stock, default settings.
- Indexes on everything we search by: `orders(date, pin)`, `orders(date, status)`, `orders(user_id, date)`, `users(username)`, `sessions(token_hash)`.

**Done when:** `db:seed:local` runs twice without errors (idempotent) and a test query returns Ama with GH₵ 110.00.

---

### F3 · Login and role-based access

**Goal:** section 5, fully working. Screen: **S1**, plus a staff login that is the same page.

- `POST /auth/login`, `/auth/logout`, `GET /auth/me`; PBKDF2 hashing; session cookie.
- `session()` middleware loads the user; `requireRole()` protects routes.
- Web: `useSession` hook, login page (S1), redirect by role, `RequireRole` guard, lazy-loaded role sections, Log out on staff screens.
- Friendly errors: wrong password, too many attempts (simple per-username counter).

**Done when:**
- Each demo account lands on its own home screen.
- Logged in as `ama`, visiting `/counter` redirects to `/`.
- Calling `POST /api/counter/orders/x/charge` with Ama's cookie returns `403` (Playwright test).

---

### F4 · The Hallmark coordinator and live connection

**Goal:** the Durable Object that all live features build on.

- `Hallmark` class with SQLite storage: load today's open orders and stock on start; write through to D1.
- `GET /api/live` upgrades to a WebSocket, checks the session, and hands the socket to `Hallmark` using the **Hibernation API** (`ctx.acceptWebSocket`), tagged with user ID and role.
- `broadcast(role, message)` and `sendToUser(userId, message)` helpers.
- Web: `useLive()` hook with automatic reconnect (back-off 1 s → 2 s → 5 s) and a small "Reconnecting…" banner.

**Done when:** two browsers are signed in; a test endpoint triggers a message and both receive it; killing Wi-Fi for 10 s shows the banner and recovers.

---

### F5 · Menu and kitchen stock

**Goal:** students see what is really available; the kitchen controls it. Screens: **S2, S3, K1**.

- `GET /menu/today` with portions left.
- S2 Home: balance card, "counter is busy · about X min" from the live wait, then **today's menu with photos, descriptions and prices**, in sections (Food, Sides & extras, Drinks, Takeout), **built from the same menu data as S3**; sold-out dishes are left off (heuristic fix 8). Nothing is added on S2: **Start my order**, kept at the bottom of the screen, opens S3.
- S3 Menu: dish rows; sold-out items shown as a plain "Sold out" tag, not a button (fix 16).
- K1 Kitchen: each item with count, **+20**, tap the count to type an exact number, **−1**, **Sold out** spaced away from +20, **Undo** (fix 11); "Low" chip at 5 or fewer (fix 12).
- Every kitchen change goes through `Hallmark` and broadcasts `stock` to everyone.

**Done when:** the kitchen marks waakye sold out and S3 on another phone updates within a second without refresh.

---

### F6 · Ordering: cart, review, confirm, PIN

**Goal:** the main student journey. Screens: **S3, S4, S5**.

- Cart in the app; **Add is disabled on unaffordable items with "Not enough balance" under the price** (fix 7). Once added, the dish shows a **− n +** stepper for its portions; **+** stops at what is left, at 10, or when the balance can't cover one more; **−** at 1 takes it out.
- Balance chip always reads **"GH₵ X left"** once something is added (fix 2).
- S4 Review: items with their portions ("Fufu ×2" and the line price), total, balance after, **Back** arrow keeping the cart (fix 1). If fewer are left than wanted: "Only 2 Boiled egg left" with **Take 2**.
- `POST /orders` → `Hallmark` checks balance and stock again, takes portions, assigns ticket and PIN, sets status (`CALLED` or `WAITING`), sets the expiry alarm.
- S5: large PIN `482 19`, items with ×n, **"Charged to your Meal Plan at the counter"** (fix 9), "Held until 13:03", Edit and Cancel.
- One open order per student per day.

**Done when:** two students confirm the last portion of chicken at the same time and exactly one succeeds; the other sees "Fried chicken just sold out" and their cart is kept. Esi orders 2 fufu and 3 waters: K1 shows fufu −2 and water −3, and S5 shows ×2 and ×3.

---

### F7 · Edit and cancel

**Goal:** students can change their mind without losing their place. Screens: **S5b, S6**.

- S6 Edit: same item list as S3, labels **Add**, then **− n +** (fix 6), removed items greyed with **"Removed · Undo"** (Undo brings back the portions the order held), new total and balance after, Back arrow.
- `PATCH /orders/current`: `Hallmark` releases removed portions and takes added ones in one step, counted in portions (1 → 3 fufu takes two); same PIN, same ticket.
- S5b Cancel sheet: "Keep my order" / "Yes, cancel order"; `DELETE /orders/current` releases portions and removes the order from the queue.
- Edit is blocked once the order is `PAID`.

**Done when:** Ama swaps chicken for fish: PIN, ticket and queue position are unchanged, chicken +1 and fish −1 in K1.

---

### F8 · Counter: find, check, charge, print

**Goal:** the cashier's flow on the existing desktop, keyboard only. Screens: **C1, C2, C3, C5**.

- C1: big PIN field with autofocus, `inputMode="numeric"`, 5 digits, Enter to find; **F2** walk-up, **F3** find by name, **F6** history (F16); Log out.
- C2: student name and ID, live balance re-check, items with ×n, total, "Check the name with the student before charging". **Esc** back; **Enter** charge, ignored for the first second after C2 opens (fix 10); **F4** edit order.
- C2 · Edit order (F4): for the student at the desk who wants to add or change something (a second chicken thigh, another water). Dish tiles as on C4 (click or 1–6 adds a portion), the order with **−** and **×** on each line, new total and the balance; **Enter** saves through `PUT /counter/orders/:id/items` and returns to C2 with the new items, **Esc** leaves it unchanged. The student's phone shows the new items.
- `POST /counter/orders/:id/charge`: `SimulatedMealPlan.charge(userId, orderId, amount)`. The unique `order_id` on `meal_plan_charges` makes a second charge impossible. Writes the timing log.
- C3: "Meal Plan charged GH₵ 30.00", new balance, coupon preview, **Reprint coupon (F5)** and printer status line (fix 4), **Enter** next order.
- Coupon print layout: `@page { size: 80mm auto; margin: 4mm }`, order number, time, counter, order ID, student ID (Meal Plan orders), items with ×n.
- **Coupon: Printer | PDF** switch on C1, remembered on that computer. PDF is for demos: C3 downloads `coupon-<ticket>.pdf` (80 mm wide, same content, "GHS" for the cedi sign) instead of opening the print dialog, and F5 downloads it again. Prints are logged either way.
- C5 errors: no order with that PIN (with "Or press F3 to find by name", fix 20); order expired; already paid; balance too low, listing every item with Remove and a "Pay the difference by cash / MoMo" option (fix 13).

**Done when:** PIN → Enter → Enter prints a coupon; pressing Enter twice quickly still charges once; the timing log has `found`, `charged`, `printed` rows.

---

### F9 · Virtual queue

**Goal:** section 6, live. Screen: **S7**.

- At confirm, `Hallmark` uses `estimatedWait` to choose `WAITING` or `CALLED`.
- On every charge, cancel and expiry: recount, `sendToUser` each waiting student `{ ahead, waitSec }`, and call everyone with ≤ `callAtPeopleLeft` ahead.
- S7: people ahead (large), about X min, **"Held until 13:03"** (fix 15), PIN, View my order, Back arrow.
- S2 shows the same live estimate for students who have not ordered yet.

**Done when:** with the rush simulator (F15) running, S7 counts down without refresh, and each student is moved to `CALLED` exactly once, at 3 ahead.

---

### F10 · "Come now" alerts

**Goal:** students can leave the line and still not miss their turn. Screen: **S8**.

- **Spike first (one day):** send a push from the Worker to a real Android phone and a real iPhone (installed to the Home Screen). Confirm it arrives with the app closed before building further.
- Generate VAPID keys once (`npx web-push generate-vapid-keys`); keep the private key as a Wrangler secret.
- Service worker (`public/sw.js`): on `push`, fetch `/api/orders/current` and show "3 people left. Come to the counter now. Come within 15 min: food held until 12:44. PIN 482 19" (fix 3). On notification click, open S5.
- Ask for permission only after a tap ("Get a come-now alert"), shown on S5.
- iPhone: if not installed, show a short "Add to Home Screen to get your alert" guide first.
- Fallback for anyone without push: the live `called` message shows a full-screen banner with sound and vibration while the app is open.

**Done when:** a student is called while their phone is locked and the notification appears; tapping it opens their PIN.

---

### F11 · Expiry

**Goal:** no food stays held for no-shows. Uses Durable Object alarms.

- On confirm and on call, set the order's deadline with `deadlineFor()`; keep one alarm for the earliest deadline and reschedule after each run.
- When it fires: mark expired orders `EXPIRED`, release portions, broadcast `stock`, recount the queue (which may call others), tell the student "Your order expired. Nothing was charged."
- Counter C5 shows "Order expired at 12:44" if that PIN is typed later.

**Done when:** in a test with holds shortened to 1 minute, an uncollected order expires, its portions return to K1, and the next waiting student is called.

---

### F12 · Walk-up orders

**Goal:** visitors and non-Meal Plan customers are served from the same stock. Screen: **C4**.

- Dish tiles with portions left (number keys 1–6 select, fix 21); summary with **×** on each item (fix 5).
- Payment method is a **toggle: Cash / Mobile money**, with a clear selected state; the main button names it, "Charge GH₵ 31.00 by cash" (**F9**).
- Takes stock through `Hallmark`, prints the same coupon, logs to the timing log. Walk-ups do not enter the virtual queue.

**Done when:** a walk-up order reduces K1 counts and prints a coupon marked "Walk-up · Cash".

---

### F13 · Admin settings and timing export

**Goal:** the cafeteria can tune the system and we can measure it. Screen: **A1**.

- Settings rows, each clearly editable: start virtual queue when wait is over **X** min; send "come now" at **X** people left; release unpaid orders after **X** min, or **X** min after the alert, whichever comes first (fix 14).
- Menu management: add, edit price, activate/deactivate, set starting portions.
- **Export timing log (CSV)** for any date: order, ticket, confirmed, called, found, charged, printed, seconds at counter.
- Settings changes go to `Hallmark` and apply immediately.

**Done when:** changing "come now" from 3 to 5 people left immediately calls the students now at 4 and 5 ahead.

---

### F14 · PWA, accessibility and polish

**Goal:** it feels like an app and passes our own heuristics.

- Web app manifest (name, icons, theme colour, `start_url: "/"`, `display: "standalone"`) for the student app; service worker caches the app shell so S5 (the PIN) opens even on weak Wi-Fi.
- Accessibility pass on every screen: focus order, visible focus, labels, `role="alert"` on errors, 44 px tap targets, no meaning by colour alone, `prefers-reduced-motion`.
- Re-check all items in the heuristic evaluation's Table 6 and the deferred findings against the built screens.
- Loading and empty states everywhere (no menu yet, counter closed, no open order).

**Done when:** Lighthouse PWA and Accessibility audits pass on S2–S7 and C1–C3, and the team re-runs the heuristic checklist with no severity 3 issues.

---

### F15 · Rush simulator, production hardening and showcase

**Goal:** prove it works under a lunch rush and is ready to show.

- `npm run rush`: scripted rush against local or a staging deploy. 40 students confirm over 2 minutes, a "cashier bot" charges every 25 s, some students cancel, one never comes. Prints a timeline and asserts:
  - the queue started at the right time
  - nobody was called twice
  - the no-show expired and its portions came back
  - no item went below 0
  - no order was charged twice
- Error handling: every API error has a friendly message on screen; `Hallmark` never crashes on bad input (Zod validation at the edge).
- Observability: Workers logs on, a `/api/admin/health` showing today's counts, errors and free-tier usage estimates.
- Backups: before each demo, `wrangler d1 export` to a dated file.
- Production deploy, seed production with demo data, run the showcase script (section 14) once end to end.

**Done when:** the rush simulator passes three times in a row on the deployed app, and the showcase script runs without a hitch.

---

### F16 · Order history

**Goal:** students can look back at what they ordered and paid; the counter keeps a record of every order it charged, with how it was paid. Screens: **S8, S9, C6**.

- S8 · Order history (`/history`, "Order history" at the top of S2): every order the student placed, newest first, 20 at a time ("Show older orders"). Each row: day, time, ticket, status (Paid, Cancelled, Expired, In progress), items, total and how it was paid.
- S9 · One order (`/history/:id`): when it was ordered and paid (or cancelled or expired: "nothing was charged"), each item with ×n and its price, the total, and the payment: "Meal Plan", or "Meal Plan + MoMo GH₵ 8.00" with the split. An open order links to S5. Another student's order is not found.
- C6 · History (**F6** on C1): a day's paid orders (today, or any day from the date field), last paid first: time, ticket, student and ID or **Walk-up**, items, total, **paid with** (Meal Plan, Cash, MoMo, or Meal Plan + Cash/MoMo for a difference), **served by**. Totals for the day: orders, Meal Plan, Cash (walk-ups and differences) and MoMo. Filter by method, search by name, student ID or ticket. Click an order (or **↑ ↓**) for its details and coupon; **F5** reprints it (or downloads the PDF again). **Esc** back to C1.
- No new tables: `orders` already keeps the payment method and any difference, and the timing log's `charged` row says who charged it. A payment method is shown only once the order is paid (a student's order says `meal_plan` from the start).
- Rules in `packages/core/src/history.ts` (`paymentLabel`, `paidWith`, `historyTotals`); the query in `server/src/history.ts` reads items and cashiers by joining the same filter, so a busy day never passes D1's 100 bound parameters.

**Done when:** after a Meal Plan order with a MoMo difference and a cash walk-up, the student sees "Meal Plan + MoMo GH₵ 8.00" on S8 and S9, and C6 shows both orders with Meal Plan, Cash and MoMo totals and reprints the coupon (`server/test/history.test.ts`, `e2e/tests/history.spec.ts`).

---

## 11. Testing

| Level | Tool | What | When |
|---|---|---|---|
| Rules | Vitest | Everything in `packages/core` | Every commit |
| API | Vitest + Cloudflare's Workers test environment | Routes, roles, `Hallmark` behaviour with local D1 | Every push to `main` |
| End to end | Playwright | The five scenarios from the heuristic evaluation, role access, double charge, sold-out race | Every push to `main` |
| Load | `npm run rush` | The lunch rush | Before every demo and release |
| With people | Mock counter with 10–15 classmates | Real timings vs the ~5 s KLM estimate for the PIN step; usability tasks | Milestone 3 |

**The five scenarios (end-to-end tests):**

1. Ama has GH₵ 30.00, orders jollof rice and fried chicken, cannot add an egg.
2. She swaps chicken for fish; PIN and queue place stay the same.
3. The counter is busy: she waits in the virtual queue and is called at 3 left.
4. Ben types 482 19, checks her name, charges, the coupon prints; then mistypes 482 91 and sees "No active order. Nothing has been charged."
5. The kitchen adds 20 chicken and marks waakye sold out; a visitor pays cash as a walk-up.

---

## 12. Deployment

```bash
wrangler login
wrangler d1 create hungerbytes              # once; copy the id into wrangler.jsonc
npm run vapid -w server                     # once: makes the push keys in server/.dev.vars
wrangler secret put VAPID_PUBLIC_KEY        # once each: paste from server/.dev.vars
wrangler secret put VAPID_PRIVATE_KEY
wrangler secret put VAPID_SUBJECT           # the team's mailto: or https: contact
npm run db:migrate:remote -w server
npm run db:seed:remote -w server            # demo data; prints the accounts' new random password once
npm run deploy                              # builds client, deploys server with assets
```

- **URL:** `https://hungerbytes.<account>.workers.dev`
- **Branching:** everyone commits and pushes straight to `main`; there are no feature branches. `main` is production, so run `npm run typecheck`, `npm run lint`, `npm test` and `npm run e2e` before pushing, and pull first (`git pull --rebase`). CI (`.github/workflows/ci.yml`) runs only when started by hand from the Actions tab ("Run workflow"), so it sends no email on every push; run it before a demo or release.
- **Database changes:** only through Drizzle migrations; never edit production tables by hand.
- **Before a demo:** `npm run backup` (saves `backups/hungerbytes-<date>-<time>.sql`), then `npm run rush -- --url https://hungerbytes.<account>.workers.dev --remote` and check `GET /api/admin/health`. To restore a backup into an empty database: `wrangler d1 execute hungerbytes --remote --file backups/<file>.sql`, then `POST /api/admin/live/reload`.
- **Rush students:** the rush creates `rush01`…`rush40` in the database it runs against, each with GH₵ 50.00 and a new random password at the start of every run (so nobody else can sign in as them). It signs in as `admin` and `ben`: set `HB_STAFF_PASSWORD` to their password on the deployed app.
- **Passwords:** the deployed app is on the internet and this repository is readable, so no account there may keep `demo1234`. `npm run db:seed:remote -w server` uses `HB_DEMO_PASSWORD` (12+ characters) or makes one up and prints it once. To change passwords later: `npm run set-password -w server -- --remote` (every staff account) or `-- --remote ama ben` (those accounts); each gets a random password, printed once, and is signed out everywhere. Set `HB_NEW_PASSWORD` to choose it instead.
- **Adding people:** an admin adds one person on A1 · People. For a whole list, copy `people/example.csv` to `people/roster.csv`, fill it in, and run `npm run people -- --remote people/roster.csv`. Each person gets a 6-character password (e.g. `Bam#47`) saved in `people/logins-…csv`: hand them out privately, then delete the file. Everyone chooses their own (8 or more characters) at their first login. `people/` is kept out of git, except the example. Running the import again only adds people who are missing.
- **Security in place:** HttpOnly, SameSite=Lax session cookies (only a hash is stored); role checks on every API route; requests that change anything, and the live socket, must come from the app's own pages (Origin check); 32 KB request bodies (1 MB for photos); a 5-try lock per account; security headers on every page and API answer (Content-Security-Policy, no framing, nosniff, HSTS) from `client/public/_headers` and `server/src/middleware/protect.ts`. `server/test/security.test.ts`, `server/test/bad-input.test.ts` and `e2e/tests/security.spec.ts` check them.
- **Push keys:** keep the same VAPID pair for good; new keys stop every saved alert subscription. Without them the app still works and shows the in-app "come now" alert, but sends no push. `GET /api/admin/live` lists recent pushes and each push service's answer.

**Counter desktop set-up for the demo:** create a Chrome shortcut that opens `/counter` in kiosk mode with silent printing (`--kiosk --kiosk-printing`, Windows). Print one coupon by hand first so Chrome remembers the paper size. On a Mac, use the normal print dialog; it costs one extra key press.

---

## 13. Staying inside the free tier

Free-tier limits stop service when exceeded; they do not bill. They reset at 00:00 UTC, which is midnight in Accra, so every lunch starts fresh.

| Resource | Free limit (per day) | Our estimate at 800 orders/day |
|---|---|---|
| Worker requests | 100,000 | ~8,000 (static files are free and not counted) |
| Durable Object requests | 100,000 (incoming WebSocket messages count at 20:1; outgoing are free) | ~8,000 |
| D1 rows written | 100,000 | ~6,500 |
| D1 rows read | 5,000,000 | well under 100,000 with indexes |

**Habits that keep us safe:**

- Index every column used in `WHERE`.
- Never `SELECT *` on a whole table on a timer.
- Push live updates from `Hallmark` instead of polling.
- Keep work per request small.
- Check the Cloudflare dashboard weekly during testing.

---

## 14. Showcase script (about 6 minutes)

**Before you start:** the script uses the sample accounts `ama`, `ben`, `akos` and `admin`, and the rush signs in as `ben` and `admin`, so keep them on (A1 · People) until the demo is over. Once Ama's order is charged she has GH₵ 0.00 left for the day: if you rehearse on the same day, top her up by GH₵ 110.00 on A1 · People first.

1. **Problem (30 s):** the Hallmark queue, our research numbers.
2. **Student (90 s):** log in as Ama → balance and live wait on S2 → GH₵ 110.00 for the day → add banku, kenkey platter, fufu and chicken thigh → exactly GH₵ 0.00 left, so egg is blocked ("Not enough balance") → confirm → her 5-digit PIN.
3. **Kitchen (30 s):** on a second screen, chicken drops by one; mark red red sold out and show S3 update live.
4. **Queue (60 s):** start `npm run rush` → Ama is in the virtual queue, the count falls → her phone buzzes "Come now".
5. **Counter (60 s):** Ben types the PIN on Ama's phone → C2 → Enter → coupon prints. Press Enter twice to show the single charge.
6. **Security (30 s):** as Ama, open `/counter` → bounced back; call the charge API → 403.
7. **Admin (30 s):** change "come now" to 5 people → students called immediately; export the timing log and show seconds per student against the KLM estimate.
8. **Close (30 s):** how this answers our how-might-we question.

---

## 15. Conventions

- **TypeScript strict** everywhere; no `any` in `packages/core`.
- **Money** in integer pesewas; format only in the UI.
- **Time** stored in UTC ISO strings; shown in Africa/Accra (also UTC+0, but keep the habit).
- **Commits:** one feature or fix each, named by its F-number, with its tests in the same commit: `feat(F6): confirm order and assign PIN`, `fix(F8): ignore Enter in first second on C2`, `test(F1): sold-out race`.
- **Screens are named by code** (S1–S8, S5b, C1–C5, K1, A1) in file names, components and tests, so design, report and code all line up.
