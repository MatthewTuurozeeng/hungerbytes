# HungerBytes

**Order online, get a PIN, pay at the counter.**
A web app that cuts the lunch queue at Hallmark Cafeteria for Meal Plan students, and gives the counter, the kitchen and the admin the live information they need to serve them.

**Live app: [hungerbytes.mealplan.workers.dev](https://hungerbytes.mealplan.workers.dev)**

Team HungerBytes · CS 314 Human-Computer Interaction · Ashesi University

**Status:** complete. Presented and demonstrated live in December 2026; see [section 14](#14-status-limits-and-next-steps) for what is still open.

---

## Contents

1. [What it does](#1-what-it-does)
2. [How it works, end to end](#2-how-it-works-end-to-end)
3. [Tech stack and why](#3-tech-stack-and-why)
4. [Repository structure](#4-repository-structure)
5. [Roles and access control](#5-roles-and-access-control)
6. [The queue](#6-the-queue)
7. [Data model](#7-data-model)
8. [API and live messages](#8-api-and-live-messages)
9. [Getting started](#9-getting-started)
10. [Features](#10-features)
11. [Testing](#11-testing)
12. [Deployment](#12-deployment)
13. [Staying inside the free tier](#13-staying-inside-the-free-tier)
14. [Status, limits and next steps](#14-status-limits-and-next-steps)
15. [Conventions](#15-conventions)

---

## 1. What it does

Students wait 10 to 45 minutes after paying at Hallmark, find wrong orders at collection, guess their Meal Plan balance, and see food run out mid-rush. HungerBytes moves ordering to the phone and keeps the counter exactly as it is today: the same desktop, the same printer, the same coupon.

| Who               | Screens     | What they can do                                                                                                                                                                                                                                                                                 |
| ----------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Meal Plan student | S1–S9, S5b | Log in, see balance and today's menu, order what is in stock (past their balance with a cash or MoMo top-up for the rest), get a 5-digit PIN, edit or cancel, wait in a virtual queue, get a "come now" alert, look back at past orders                                                          |
| Counter staff     | C1–C6      | Type the PIN, check name and items, edit the order, charge the Meal Plan (topped up by cash or MoMo if short) or take it all by cash or MoMo, print the coupon, reprint, handle errors, take walk-up orders, see the day's paid orders, cancel an unpaid order or refund a paid one the same day |
| Kitchen lead      | K1          | See portions left, add a pan (+20 or a typed number), mark sold out, undo, add a dish with its photo                                                                                                                                                                                             |
| Admin             | A1          | On four tabs (People, Menu, Queue settings, Timing log): manage people's accounts, passwords and Meal Plan top-ups, the menu, the queue and expiry settings, and export the timing log                                                                                                          |

**Simulated on purpose:** the Meal Plan balance and student accounts live in our own database, so everything runs without any outside system. The balance is read and charged in one place (`server/src/mealplan/`), so it could be connected to a real system later without changing any screen.

**Design rules (from our edge-case review and heuristic evaluation):**

- Pay at the counter, not in the app. The balance is checked when ordering and again at the counter.
- **Mixed payment (top-up):** an order can cost more than the balance. The Meal Plan pays what it can, and the student chooses on S4 (or S6) to pay the rest by cash or MoMo at the counter. GH₵ 10.00 left and a GH₵ 15.00 chicken: Meal Plan 10, cash 5. C2 starts on that choice. One coupon and the day's records show the split, so the counter never has to print staff coupons to make up the difference.
- Every student has GH₵ 110.00 a day. It goes down as they are charged, and nothing is carried over to the next day.
- One-time 5-digit PIN, shown as `482 19`. Editing keeps the same PIN and queue place.
- One open order per student. Students choose how many portions of each dish: at most 10 of one dish per order (`MAX_PER_ITEM` in `packages/core`), and never more than are left. Stock goes down when an order is confirmed and comes back when it is cancelled or expires.
- Unpaid orders expire 45 minutes after confirming, or 15 minutes after the "come now" alert, whichever comes first.
- The virtual queue starts only when the estimated wait is over 5 minutes. "Come now" is sent at 3 people left. These numbers are admin settings.
- A charge can never happen twice for the same order.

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
"come now" alert ◄────────────── call anyone with ≤ 3 ahead
walk to counter ───────────────────────────────────────────────────────► C1 type PIN
                                 find order, re-check balance ◄────────── C2 check name + items
                                 charge once (order ID)  ◄─────────────── Enter
                                 order PAID, queue shrinks ──────────────► C3 coupon prints
collect food with coupon
```

---

## 3. Tech stack and why

Everything is free, needs no credit card, and does not go to sleep when traffic stops.

| Layer      | Choice                                                                | Why it fits HungerBytes                                                                                                                                                                                                    |
| ---------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Front end  | **React + Vite + TypeScript**, Tailwind CSS v4, installable PWA | Nearly every screen is behind a login, so server rendering adds little. A Vite build is static files, which Cloudflare serves free and unlimited.                                                                          |
| API        | **Hono** on **Cloudflare Workers**                        | Small, fast, built for Workers. Workers never sleep, so the first student at 12:00 is not slowed by a cold server.                                                                                                         |
| Live state | **One Cloudflare Durable Object, `Hallmark`**                 | A single coordinator that handles every order, charge and stock change one at a time. Two students cannot get the last chicken; two orders cannot get the same PIN. Holds the WebSocket connections and the expiry alarms. |
| Database   | **Cloudflare D1** (SQLite) + **Drizzle ORM**              | Users, menu, orders, settings and the timing log. Typed queries and versioned migrations. 7 days of point-in-time recovery on the free plan.                                                                               |
| Rules      | **`packages/core`**, plain TypeScript + **Zod**         | Every business rule as a pure function, shared by the API and the app, testable in milliseconds.                                                                                                                           |
| Alerts     | **Web Push** (service worker) + live WebSocket                  | Free. SMS would cost money per message.                                                                                                                                                                                    |
| Printing   | Browser `window.print()` with an 80 mm coupon layout                | Uses the printer the counter already has.                                                                                                                                                                                  |
| Tests      | **Vitest** (rules, API), **Playwright** (end to end)      | Free and fast; run locally, or in CI on demand.                                                                                                                                                                            |
| Tooling    | **npm** workspaces, **Wrangler**, GitHub Actions          | Wrangler runs Workers, D1 and the Durable Object locally, so we develop without using the daily free limits.                                                                                                               |

---

## 4. Repository structure

```
hungerbytes/
├─ packages/core/           # the rules of HungerBytes: no Cloudflare, no React
│  ├─ src/                  # order, pin, stock, balance, queue, expiry, timing, history, people,
│  │                        # schemas (Zod) and types
│  └─ test/                 # Vitest: one file per rule file
├─ server/                  # backend: Cloudflare Worker (serves the API and the built web app)
│  ├─ src/
│  │  ├─ index.ts           # Hono app, route mounting, static assets
│  │  ├─ routes/            # auth, menu, orders, counter, kitchen, admin, people, push, live…
│  │  ├─ middleware/        # session, requireRole, protect (security headers, Origin check)
│  │  ├─ auth/              # password hashing, sessions
│  │  ├─ hallmark/          # Hallmark Durable Object (live state, WebSockets, alarms)
│  │  ├─ mealplan/          # SimulatedMealPlan: daily balance and charges
│  │  ├─ people/            # easy first passwords
│  │  ├─ push/              # VAPID signing and sending
│  │  └─ db/                # Drizzle schema
│  ├─ drizzle/              # SQL migrations
│  ├─ scripts/              # people import, backup, set-password, VAPID keys, rush simulator
│  ├─ seed/                 # demo users, menu, dish photos
│  ├─ test/                 # Vitest: API and Hallmark
│  └─ wrangler.jsonc
├─ client/                  # frontend: React + Vite
│  ├─ public/               # manifest.webmanifest, icons, sw.js, _headers
│  └─ src/
│     ├─ main.tsx, router.tsx
│     ├─ landing/, login/   # the landing page; S1 and first-login password
│     ├─ ui/                # shared components and theme
│     ├─ lib/               # api client, session hook, live socket, push, contact email…
│     └─ roles/             # student, counter, kitchen, admin
├─ e2e/                     # Playwright tests
├─ people/example.csv       # the format of the people import
├─ HungerBytes_Dev_Handoff/ # the design: tokens, measurements and screens from Figma
└─ .github/workflows/ci.yml
```

**Rule of thumb:** if it is a decision about cafeterias (who is ahead, what expires, what can be afforded), it goes in `packages/core`. If it is about HTTP, storage or screens, it goes in `client/` (screens) or `server/` (HTTP, storage).

---

## 5. Roles and access control

**The user never chooses a role. The account carries it.** There is one login page (username or student ID, and password) with no role picker.

| Layer            | What it does                                                                                                                                         | Where                         |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| 1. Account       | `users.role` is `student`, `counter`, `kitchen` or `admin`. Accounts are added by an admin or by the import only.                          | D1                            |
| 2. Login         | Checks the password hash, creates a session, sets an `HttpOnly; Secure; SameSite=Lax` cookie, returns the role.                                    | `routes/auth.ts`            |
| 3. Redirect      | Sends each role to its home: `/`, `/counter`, `/kitchen`, `/admin`.                                                                          | `client/src/router.tsx`     |
| 4. Route guard   | A student who types `/counter` is sent back to `/`. Each role's screens are a separate lazy-loaded chunk, so students never download staff code. | `RequireRole` component     |
| 5. Server check  | **The real protection.** Every staff endpoint runs `requireRole(...)`. Wrong role returns `403`, whatever the browser shows.               | `middleware/requireRole.ts` |
| 6. Own data only | Student endpoints read the user ID from the session, never from the URL or body.                                                                     | all student routes            |

**Passwords:** hashed with PBKDF2 (SHA-256) through the Web Crypto API, with a salt per user; 5 wrong tries lock the account for 5 minutes.

**Rate limits, by role** (`rateLimit()` in `server/src/middleware/protect.ts`, limits in `server/wrangler.jsonc`), so a script can't use up the day's free requests and stop the app for everyone. Counted by Cloudflare's Workers rate limiter, per minute:

| Who                       | Counted by                                                    | Limit a minute                        |
| ------------------------- | ------------------------------------------------------------- | ------------------------------------- |
| Logging in                | IP address (campus Wi-Fi shares addresses, so it is generous) | 60                                    |
| Anyone else not signed in | IP address                                                    | 300                                   |
| Student                   | the student, never the address                                | 120 (about 10× the busiest real use) |
| Counter, kitchen, admin   | not limited: few, trusted, and never to be stopped mid-lunch  | none                                  |

Over the limit, the answer is `429 too_many_requests` with `Retry-After: 60`, and every screen shows "Too many requests in a short time" with the wait counting down. The automated tests run with `RATE_LIMIT=off` (they log in far faster than people do); `server/test/rate-limit.test.ts` checks the limits themselves. A new account gets a 6-character password (e.g. `Bam#47`), and its owner must choose their own (8 or more characters) at first login: until then every route but `/auth/*` refuses them.

**Forgotten passwords:** "Forgot your password?" on the login page tells students to see the admin in person or email the address in `client/src/lib/contact.ts`. The admin checks who is asking (their ID card, or that the email came from their Ashesi address), gives them a new one on A1 · People → **New password**, and they choose their own again.

**Sessions:** a random 32-byte token in the cookie, its SHA-256 hash in the `sessions` table. Student sessions last 30 days. Counter, kitchen and admin sessions end at midnight, and C1, K1 and A1 have a Log out button.

---

## 6. The queue

The `Hallmark` Durable Object owns the queue. Every change goes through it, one at a time.

**Definitions**

- Every confirmed order gets a **ticket** for the day: 1, 2, 3… in confirmation order. Separate from the PIN.
- An order is **in the queue** from confirmation until it is **charged**, **cancelled** or **expired**.
- **People ahead** = orders in the queue with a lower ticket.
- **Service time** = average gap between the last 10 charges, ignoring gaps over 3 minutes (counter breaks). Until 6 charges have happened that day, use the default (30 s, an admin setting).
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
  confirm ──► WAITING ──(≤3 ahead)──► CALLED ──(charged)──► PAID
                 │                    │
                 ├─(cancel)─► CANCELLED
                 ├─(45 min)─► EXPIRED  ├─(cancel)─► CANCELLED
                                       └─(15 min after call, or 45 min total)─► EXPIRED
```

CANCELLED and EXPIRED return the order's portions to stock. A WAITING order can also be charged (the student came early).

The counter can also cancel an open order for the student at the desk (C2 · Cancel order, the same as S5b), and **refund** a paid order the same day (C6 · Cancel and refund): `PAID → REFUNDED`. The Meal Plan part goes back on the Meal Plan; cash and MoMo are handed back by the counter. The cashier says whether the food was handed over: if not, its portions go back on sale. A refunded order's PIN and coupon stop working, it shows in C6 outside the day's takings, and the student can order again. Only today's orders: the Meal Plan is a daily amount.

---

## 7. Data model

**D1 (permanent records)**

| Table                  | Key columns                                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `users`              | id, username, display_name, student_id (nullable), role, password_hash, salt, created_at, must_change_password, disabled_at; student_id **unique**                                                                                                                                                                                                                                                     |
| `sessions`           | token_hash, user_id, expires_at                                                                                                                                                                                                                                                                                                                                                                              |
| `meal_plan_accounts` | user_id, balance_pesewas, balance_date. Every student has GH₵ 110.00 a day (`DAILY_MEAL_PLAN_PESEWAS` in core): the balance is what is left on `balance_date`, and on any later day it is the full amount again. Nothing is carried over                                                                                                                                                                |
| `meal_plan_topups`   | id, user_id, amount_pesewas, admin_user_id, created_at                                                                                                                                                                                                                                                                                                                                                       |
| `meal_plan_charges`  | id, user_id, order_id **unique**, amount_pesewas, created_at                                                                                                                                                                                                                                                                                                                                           |
| `favourites`         | user_id, item_id, created_at; `(user_id, item_id)` **primary key**. Kept while a dish is turned off, so it comes back with the dish; at most 30 a student                                                                                                                                                                                                                                            |
| `menu_items`         | id, name, price_pesewas, active, sort, starting_portions, category (`main`, `side`, `drink`), description, image_version (0 = no photo: the app draws the dish)                                                                                                                                                                                                                                        |
| `menu_images`        | item_id, content_type, data (base64 JPEG/PNG/WebP, at most 512 KB; the kitchen tablet shrinks photos to 640 × 640 first), updated_at. One photo per dish, stored in D1 itself (no file storage). The demo dishes' photos are in `server/seed/photos/<item id>.jpg` and loaded by the seed                                                                                                                 |
| `daily_stock`        | date, item_id, portions_left, sold_out                                                                                                                                                                                                                                                                                                                                                                       |
| `orders`             | id, date, ticket, pin, user_id (nullable for walk-up), status, total_pesewas, confirmed_at, called_at, paid_at, cancelled_at, expired_at, refunded_at, payment_method, difference_pesewas, difference_method (the cash/MoMo top-up actually taken), top_up_method (how the student said they'd pay what the Meal Plan doesn't cover, when ordering); `(date, pin)` and `(date, ticket)` **unique** |
| `order_items`        | order_id, item_id, qty (portions, 1–10 for Meal Plan orders; walk-ups up to 20), price_pesewas (for one portion)                                                                                                                                                                                                                                                                                            |
| `settings`           | key, value (`queueTriggerMinutes`, `callAtPeopleLeft`, `holdMinutes`, `holdAfterCallMinutes`, `defaultServiceSeconds`)                                                                                                                                                                                                                                                                             |
| `push_subscriptions` | user_id, endpoint, p256dh, auth, created_at                                                                                                                                                                                                                                                                                                                                                                  |
| `timing_log`         | id, order_id, event (`pin_typed`, `found`, `charged`, `printed`, `reprinted`, `cancelled`, `refunded`), at, counter_user_id                                                                                                                                                                                                                                                                    |

**Money is stored as whole pesewas (integers)**, never floating point. GH₵ 15.00 = `1500`.

**Durable Object storage (live state for today):** open orders (ticket, PIN, status, items, deadlines), stock counts, recent charge timestamps, and the PINs in use today. It writes through to D1 on every status change, so D1 is always the record of truth for history and exports.

---

## 8. API and live messages

All routes are under `/api`. Requests and responses are validated with the Zod schemas in `packages/core`.

| Method and path                                                                                                                      | Role                  | Purpose                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------ | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /auth/login` · `POST /auth/logout` · `GET /auth/me`                                                                    | any                   | Session                                                                                                                                                                                                                                                                                                                                                                   |
| `GET /health`                                                                                                                      | public                | `{ ok: true }`                                                                                                                                                                                                                                                                                                                                                          |
| `POST /auth/password`                                                                                                              | any, first login only | Replace the password they were handed. Until then every other route answers 403 `must_change_password`                                                                                                                                                                                                                                                                  |
| `GET /menu/today`                                                                                                                  | student, counter      | Items, prices, portions left, sold out                                                                                                                                                                                                                                                                                                                                    |
| `GET /me/balance`                                                                                                                  | student               | Today's balance                                                                                                                                                                                                                                                                                                                                                           |
| `GET /me/favourites` · `PUT` / `DELETE /me/favourites/:itemId`                                                                | student               | Favourite dishes (oldest first, on today's menu or not); star / unstar one, answering with the whole list                                                                                                                                                                                                                                                                 |
| `POST /orders`                                                                                                                     | student               | Confirm an order, `{ items: [{ itemId, qty }], topUp? }`, each dish once with its portions → PIN, ticket, status, deadline. Past the balance only with `topUp: "cash" \| "momo"` (the rest, paid at the counter); otherwise `409 not_enough_balance`. The older `{ itemIds }` (one portion each) is still read, for a phone running an earlier version of the app |
| `GET /orders/current`                                                                                                              | student               | The student's open order                                                                                                                                                                                                                                                                                                                                                  |
| `PATCH /orders/current`                                                                                                            | student               | Edit items and quantities, same body as `POST /orders`, `topUp` included (same PIN and ticket)                                                                                                                                                                                                                                                                        |
| `DELETE /orders/current`                                                                                                           | student               | Cancel                                                                                                                                                                                                                                                                                                                                                                    |
| `GET /counter/orders/by-pin/:pin`                                                                                                  | counter               | Find order + live balance re-check                                                                                                                                                                                                                                                                                                                                        |
| `GET /counter/orders/search?name=`                                                                                                 | counter               | Find by name (F3)                                                                                                                                                                                                                                                                                                                                                         |
| `GET /orders/history?before=` · `GET /orders/history/:id`                                                                       | student               | The student's own orders, newest first, 20 a page (`nextBefore` asks for the next); one order. Items, total, status and how it was paid                                                                                                                                                                                                                                 |
| `GET /counter/history?date=YYYY-MM-DD`                                                                                             | counter               | A day's paid orders (today by default), last paid first: student or walk-up, items, total, payment method, any difference by cash or MoMo, who charged it; and the day's totals by Meal Plan, cash and MoMo                                                                                                                                                               |
| `PUT /counter/orders/:id/items`                                                                                                    | counter               | C2 · Edit order: the student at the desk adds or changes items or quantities; same body as `POST /orders`. Stock is taken and returned, the student's phone is updated, the balance is not checked (C2 takes any difference by cash/MoMo)                                                                                                                              |
| `POST /counter/orders/:id/charge`                                                                                                  | counter               | Charge once (idempotent on order ID) + timing log; can remove items or take the difference by cash/MoMo (`payDifference`) when the balance is too low; `payAll` takes the whole order by cash/MoMo and leaves the Meal Plan alone                                                                                                                                     |
| `POST /counter/orders/:id/printed` · `POST /counter/orders/:id/reprint`                                                         | counter               | Log the coupon print / a reprint                                                                                                                                                                                                                                                                                                                                          |
| `POST /counter/orders/:id/cancel`                                                                                                  | counter               | Cancel an unpaid order for the student at the desk; portions go back                                                                                                                                                                                                                                                                                                      |
| `POST /counter/orders/:id/refund`                                                                                                  | counter               | Refund a paid order of today (`{restock}`): Meal Plan part back on the Meal Plan, status `REFUNDED`; with `restock` the portions go back on sale                                                                                                                                                                                                                    |
| `POST /counter/walkup`                                                                                                             | counter               | Walk-up order + payment method                                                                                                                                                                                                                                                                                                                                            |
| `GET /kitchen/stock` · `POST /kitchen/stock/:itemId`                                                                            | kitchen               | Read stock; add portions, take portions off (−1), set count, sold out, undo                                                                                                                                                                                                                                                                                              |
| `POST /kitchen/menu` · `PUT /kitchen/menu/:itemId/photo`                                                                        | kitchen               | Add a dish or drink, on sale from today; upload a dish photo (the image as the body). A name another dish has, on or off, is refused (`409 name_taken`) here and on the admin's route                                                                                                                                                                                   |
| `GET /images/menu/:itemId?v=`                                                                                                      | public                | A dish photo, cached for a year (the version changes with each new photo)                                                                                                                                                                                                                                                                                                 |
| `GET /admin/settings` · `PUT /admin/settings`                                                                                   | admin                 | Queue and expiry settings                                                                                                                                                                                                                                                                                                                                                 |
| `GET/POST /admin/menu` · `PATCH /admin/menu/:itemId` · `PUT /admin/menu/:itemId/photo`                                       | admin                 | Manage menu: list, add a dish (`active=false` adds it turned off), change it, upload a photo                                                                                                                                                                                                                                                                            |
| `GET/POST /admin/people` · `PATCH /admin/people/:id` · `POST /admin/people/:id/password` · `POST /admin/people/:id/topup` | admin                 | Accounts: list, add (the password is in the answer once), turn off or on, give a new password, top up a Meal Plan for that day                                                                                                                                                                                                                                            |
| `GET /admin/timing-log.csv?date=`                                                                                                  | admin                 | Export                                                                                                                                                                                                                                                                                                                                                                    |
| `GET /admin/health`                                                                                                                | admin                 | Today's orders, money and seconds at the counter; open orders, sold-out dishes, connections; server errors today (with the last 20); free-tier usage estimates; `ok: false` with `problems` when part of it can't be read                                                                                                                                             |
| `GET /admin/live` · `POST /admin/live/notice` · `POST /admin/live/reload`                                                    | admin                 | Who is connected and Hallmark's view of today; send a notice to every screen (live check); make Hallmark re-read today from D1 after a manual fix or restore                                                                                                                                                                                                              |
| `GET /push/key` · `POST /push/subscribe` · `DELETE /push/subscribe`                                                          | student               | The VAPID public key; save or remove this browser's push subscription (push services only: FCM, Apple, Mozilla, Windows)                                                                                                                                                                                                                                                  |
| `GET /live` (WebSocket upgrade)                                                                                                    | any signed-in         | Live updates, filtered by role                                                                                                                                                                                                                                                                                                                                            |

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
git clone https://github.com/MatthewTuurozeeng/hungerbytes.git && cd hungerbytes
npm install

# create the local database and load demo data
npm run db:migrate:local -w server
npm run db:seed:local -w server

# run everything locally (API + Durable Object + D1 + web app)
npm run dev
```

`npm run dev` runs Vite for the app and `wrangler dev` for the API, with Vite proxying `/api` to Wrangler. Open http://localhost:5173.

**Dish photos.** When the kitchen (K1) or admin uploads a photo, the tablet crops it to a 640 × 640 JPEG and sends it to the API, which keeps it in the D1 table `menu_images` (base64, one row per dish) and adds 1 to the dish's `image_version`. The app shows it from `/api/images/menu/<id>?v=<version>`, and every phone gets it at once through the live socket. Locally that database is a file under `server/.wrangler/state/`; deployed, it is the D1 database on Cloudflare. The photos of the demo menu are kept in git, in `server/seed/photos/<item id>.jpg` (480 × 480): `db:seed:local` / `db:seed:remote` load them for any dish that has no photo yet, and never replace one the kitchen or admin has uploaded. To change a demo photo for good, replace its file there.

**Tests have their own database.** `npm run e2e` starts its own app on ports 5174 and 8788, with its own database in `server/.wrangler/e2e/`, and you can keep `npm run dev` running meanwhile. The tests reset orders, stock and photos as they go, and never touch the dishes, photos or orders you entered on 5173.

**Demo accounts (local seed data only)**

On your machine every demo account's password is `demo1234`. The deployed app never uses it: `db:seed:remote` gives its accounts a random password (see section 12).

| Username  | Password     | Role    | Balance           |
| --------- | ------------ | ------- | ----------------- |
| `ama`   | `demo1234` | student | GH₵ 110.00 a day |
| `kofi`  | `demo1234` | student | GH₵ 110.00 a day |
| `esi`   | `demo1234` | student | GH₵ 110.00 a day |
| `ben`   | `demo1234` | counter | –                |
| `akos`  | `demo1234` | kitchen | –                |
| `admin` | `demo1234` | admin   | –                |

**Menu seed:** 20 dishes, drinks and takeout items, in `server/seed/data.ts`.

**Useful scripts**

| Command                                                                     | What it does                                                                                             |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `npm run dev`                                                             | Run the whole app locally                                                                                |
| `npm run dev:client`                                                      | Run only the frontend (Vite, port 5173)                                                                  |
| `npm run dev:server`                                                      | Run only the backend (Wrangler, port 8787)                                                               |
| `npm test`                                                                | Vitest for `packages/core` and `server`                                                              |
| `npm run typecheck` / `npm run lint` / `npm run format:check`         | The other checks before pushing                                                                          |
| `npm run e2e`                                                             | Playwright end-to-end tests (their own app on 5174/8788 and database in `server/.wrangler/e2e`)        |
| `npm run rush`                                                            | Run the lunch-rush simulator against local (`npm run dev` running); about 16 minutes                   |
| `npm run rush -- --fast`                                                  | The same rush 10× faster (about 2 minutes), for a quick check                                           |
| `npm run rush -- --url https://hungerbytes.mealplan.workers.dev --remote` | The rush against a deployed app                                                                          |
| `npm run people -- --remote people/roster.csv`                            | Create an account for everyone in a CSV (`--check` only checks it; `--local` for the local database) |
| `npm run set-password -w server -- --remote ben`                          | Give an account a new random password (every staff account if none is named)                             |
| `npm run backup`                                                          | Export the deployed database to `backups/` (`-- --local` for the local one)                          |
| `npm run db:generate -w server`                                           | Generate a migration from the Drizzle schema                                                             |
| `npm run db:migrate:local -w server` / `db:migrate:remote`              | Apply migrations                                                                                         |
| `npm run db:seed:local -w server` / `db:seed:remote`                    | Load demo data and the dish photos in `server/seed/photos` (safe to rerun; only adds what is missing)  |
| `npm run db:query:local -w server "SELECT …"`                            | Run SQL against the local database                                                                       |
| `npm run deploy`                                                          | Build the web app and deploy the Worker                                                                  |

---

## 10. Features

Code comments, tests and commits name features by these numbers. "fix 7" and the like are the fixes from our heuristic evaluation.

|     | Feature                                                                   | Screens        | Tests (`e2e/tests/`, unless noted)                           |
| --- | ------------------------------------------------------------------------- | -------------- | -------------------------------------------------------------- |
| F0  | Project skeleton and pipeline                                             | –             | `.github/workflows/ci.yml`                                   |
| F1  | Core rules                                                                | –             | `packages/core/test/`                                        |
| F2  | Database and seed data                                                    | –             | `server/test/seed.test.ts`                                   |
| F3  | Login, role-based access, first-login password, login help                | S1, S1b        | `f3-login`, `forgot-password`                              |
| F4  | The Hallmark coordinator and live connection                              | all            | `f4-live`                                                    |
| F5  | Menu, search and sections, favourites, dish photos and kitchen stock      | S2, S3, S6, K1 | `f5-stock`, `menu-search`, `favourites`, `menu-photos` |
| F6  | Ordering: cart, quantities, review, PIN, takeout, top-up past the balance | S3, S4, S5     | `f6-ordering`, `quantities`, `takeout`, `top-up`       |
| F7  | Edit and cancel                                                           | S5b, S6        | `f7-edit-cancel`                                             |
| F8  | Counter: find, check, edit, charge, print                                 | C1, C2, C3, C5 | `f8-counter`                                                 |
| F9  | Virtual queue                                                             | S7             | `f9-queue`                                                   |
| F10 | "Come now" alerts (Web Push, asked for right after ordering; a banner in the app) | alert | `f10-come-now`                                               |
| F11 | Expiry                                                                    | S5, C5         | `f11-expiry`                                                 |
| F12 | Walk-up orders                                                            | C4             | `f12-walkup`                                                 |
| F13 | Admin: tabs for people, menu, queue settings and the timing export        | A1             | `f13-admin`, `people`                                      |
| F14 | Installable app, offline PIN, accessibility, landing page                 | all            | `f14-a11y`, `f14-offline`, `landing`                     |
| F15 | Rush simulator, security, health and backups                              | –             | `npm run rush`, `security`                                 |
| F16 | Order history                                                             | S8, S9, C6     | `history`                                                    |

The daily Meal Plan balance is tested in `daily-balance`. In the Figma file S8 is the "come now" alert, which is the phone's own notification; in the code S8 is the order history.

**Counter keys:** Enter = main action, Esc = back, **F2** walk-up, **F3** find by name, **F4** edit the order, **F5** reprint the coupon, **F6** history, **F9** charge a walk-up. On the order check (C2), **P** / **C** / **M** pay the whole order by Meal Plan, cash or mobile money.

**Coupons:** centred, with the items, quantities and amounts in a table, on a page sized to the content (up to 80 mm wide). Under the table: how it was paid, in full or with how much of a cash or MoMo top-up. The **Printer | PDF** switch on C1 is remembered on that computer; PDF is for demos and downloads `coupon-<ticket>.pdf` instead of printing.

**iPhone alerts** only work once the app is added to the Home Screen; the app shows how. Anyone without push gets a full-screen banner with sound and vibration while the app is open.

**The rush** (`npm run rush`): 40 students confirm over 2 minutes, a cashier bot charges every 25 s, some cancel and one never comes. It checks that the queue started at the right time, nobody was called twice, the no-show's portions came back, no item went below 0 and no order was charged twice.

---

## 11. Testing

| Level       | Tool                                           | What                                                                                 | When                          |
| ----------- | ---------------------------------------------- | ------------------------------------------------------------------------------------ | ----------------------------- |
| Rules       | Vitest                                         | Everything in `packages/core`                                                      | Before every push             |
| API         | Vitest + Cloudflare's Workers test environment | Routes, roles, `Hallmark` behaviour with local D1                                  | Before every push             |
| End to end  | Playwright, with axe                           | The features in section 10, role access, double charge, sold-out race, accessibility | Before every push             |
| Load        | `npm run rush`                               | The lunch rush                                                                       | Before every release          |
| With people | Mock counter sessions with classmates          | Real timings vs the ~5 s KLM estimate for the PIN step; usability tasks              | Done, 29 Nov to 9 Dec 2026    |

**Result of the sessions with people** (from the timing log): once the counter staff had practised, the median time at the counter, from typing the PIN to the charge, was 10 s (7 orders, 9 December), against about 45 s in the first sessions. From "come now" to paid, walking over included, the median was about 3 minutes (17 orders). These were small test groups, not a lunch rush.

Nothing runs automatically on push. CI (`.github/workflows/ci.yml`) runs the same checks when started by hand from the Actions tab.

---

## 12. Deployment

**Live: https://hungerbytes.mealplan.workers.dev** (Cloudflare Workers and D1).

To deploy a change, after the checks pass:

```bash
npm run backup                              # if the database changes
npm run db:migrate:remote -w server         # if there are new migrations
npm run deploy                              # builds the client, deploys the server with it
```

Deploying is by hand, from a computer signed in with `npx wrangler login`. Pushing to GitHub does not deploy.

First time only, in a new Cloudflare account (run the `wrangler` commands in `server/`):

```bash
npx wrangler login
npx wrangler d1 create hungerbytes          # copy the id into wrangler.jsonc
npm run vapid -w server                     # makes the push keys in server/.dev.vars
npx wrangler secret put VAPID_PUBLIC_KEY    # paste each from server/.dev.vars
npx wrangler secret put VAPID_PRIVATE_KEY
npx wrangler secret put VAPID_SUBJECT       # the team's mailto: or https: contact
npm run db:migrate:remote -w server
npm run db:seed:remote -w server            # demo data; prints the accounts' new random password once
npm run deploy
```

- **Branching:** everyone commits and pushes straight to `main`; there are no feature branches. Run `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` and `npm run e2e` before pushing, and pull first (`git pull --rebase`).
- **Database changes:** only through Drizzle migrations; never edit production tables by hand.
- **Before a busy day or a risky change:** `npm run backup` (saves `backups/hungerbytes-<date>-<time>.sql`), then `npm run rush -- --url https://hungerbytes.mealplan.workers.dev --remote` and check `GET /api/admin/health`. To restore a backup into an empty database, in `server/`: `npx wrangler d1 execute hungerbytes --remote --file ../backups/<file>.sql`, then `POST /api/admin/live/reload`.
- **Rush students:** the rush creates `rush01`…`rush40` in the database it runs against, each with GH₵ 50.00 and a new random password at the start of every run (so nobody else can sign in as them). It signs in as `admin` and `ben`: set `HB_STAFF_PASSWORD` to their password on the deployed app.
- **Passwords:** the deployed app is on the internet and `demo1234` is written in this repository, so no account there may keep it. `npm run db:seed:remote -w server` uses `HB_DEMO_PASSWORD` (12+ characters) or makes one up and prints it once. To change passwords later: `npm run set-password -w server -- --remote` (every staff account) or `-- --remote ama ben` (those accounts); each gets a random password, printed once, and is signed out everywhere. Set `HB_NEW_PASSWORD` to choose it instead.
- **Adding people:** an admin adds one person on A1 · People. For a whole list, copy `people/example.csv` to `people/roster.csv`, fill it in, and run `npm run people -- --remote people/roster.csv`. Each person gets a 6-character password (e.g. `Bam#47`) saved in `people/logins-…csv`: hand them out privately, then delete the file. `people/` is kept out of git, except the example. Running the import again only adds people who are missing.
- **Security in place:** HttpOnly, SameSite=Lax session cookies (only a hash is stored); role checks on every API route; requests that change anything, and the live socket, must come from the app's own pages (Origin check); 32 KB request bodies (1 MB for photos); a 5-try lock per account; rate limits by role (staff not limited); security headers on every page and API answer (Content-Security-Policy, no framing, nosniff, HSTS) from `client/public/_headers` and `server/src/middleware/protect.ts`. `server/test/security.test.ts`, `server/test/bad-input.test.ts` and `e2e/tests/security.spec.ts` check them.
- **Push keys:** keep the same VAPID pair for good; new keys stop every saved alert subscription. Without them the app still works and shows the in-app "come now" alert, but sends no push. `GET /api/admin/live` lists recent pushes and each push service's answer.

**Counter desktop set-up:** create a Chrome shortcut that opens `/counter` in kiosk mode with silent printing (`--kiosk --kiosk-printing`, Windows). Print one coupon by hand first so Chrome remembers the paper size. On a Mac, use the normal print dialog; it costs one extra key press.

---

## 13. Staying inside the free tier

Free-tier limits stop service when exceeded; they do not bill. They reset at 00:00 UTC, which is midnight in Accra, so every lunch starts fresh.

| Resource                | Free limit (per day)                                                   | Our estimate at 800 orders/day                 |
| ----------------------- | ---------------------------------------------------------------------- | ---------------------------------------------- |
| Worker requests         | 100,000                                                                | ~8,000 (static files are free and not counted) |
| Durable Object requests | 100,000 (incoming WebSocket messages count at 20:1; outgoing are free) | ~8,000                                         |
| D1 rows written         | 100,000                                                                | ~6,500                                         |
| D1 rows read            | 5,000,000                                                              | well under 100,000 with indexes                |

**Habits that keep us safe:**

- Index every column used in `WHERE`.
- Never `SELECT *` on a whole table on a timer.
- Push live updates from `Hallmark` instead of polling.
- Keep work per request small.
- Check the Cloudflare dashboard weekly.

---

## 14. Status, limits and next steps

**Status:** complete. The live app stays up at the link at the top. The demo accounts in section 9 are for a local copy; on the deployed app, accounts are added on A1 · People or with `npm run people`.

**Still open**

- **The Meal Plan is simulated**, not connected to Ashesi's system. Every balance and charge goes through `server/src/mealplan/`, so connecting the real one changes no screen.
- **iPhone alerts need the app on the Home Screen.** Apple only lets a web app send notifications once it is added to the Home Screen (iOS 16.4 or later). The app shows the steps; without them, the open app still shows a full-screen alert.
- **Refunds work on the same day only**, because the Meal Plan is a daily amount.
- **Tested with small groups, not a real lunch rush.** With few people the virtual queue rarely started; the rush simulator (`npm run rush`) is the only test of a full queue.

**What we would do next**

- Connect the real Meal Plan system.
- Publish a native app, so iPhone alerts need no set-up.
- Add a kitchen screen for incoming orders.
- Run a full lunch-rush trial at Hallmark and measure the real time in line.

---

## 15. Conventions

- **TypeScript strict** everywhere; no `any` in `packages/core`.
- **Money** in integer pesewas; format only in the UI.
- **Time** stored in UTC ISO strings; shown in Africa/Accra (also UTC+0, but keep the habit).
- **Commits:** one feature or fix each, named by its F-number, with its tests in the same commit: `feat(F6): confirm order and assign PIN`, `fix(F8): ignore Enter in first second on C2`, `test(F1): sold-out race`.
- **Screens are named by code** (S1–S9, S5b, C1–C6, K1, A1) in file names, components and tests, so design, report and code all line up.
