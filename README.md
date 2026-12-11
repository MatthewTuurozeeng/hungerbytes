# HungerBytes

**Order online, get a PIN, pay at the counter.**
A web app that cuts the lunch queue at Hallmark Cafeteria for Meal Plan students, and gives the counter, the kitchen and the admin the live information they need to serve them.

**Live app: [hungerbytes.mealplan.workers.dev](https://hungerbytes.mealplan.workers.dev)**

Team HungerBytes · CS 314 Human-Computer Interaction · Ashesi University

**Status:** complete. Presented and demonstrated live in December 2026; see [Status and next steps](#status-and-next-steps).

---

## What it does

Students wait 10 to 45 minutes after paying at Hallmark, find wrong orders at collection, guess their Meal Plan balance, and see food run out mid-rush. HungerBytes moves ordering to the phone and keeps the counter as it is today: the same desktop, the same printer, the same coupon.

| Who               | Screens    | What they can do                                                                                                                                                                   |
| ----------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Meal Plan student | S1–S9, S5b | See balance and today's menu, order what is in stock, get a 5-digit PIN, edit or cancel, wait in a virtual queue, get a "come now" alert, look back at past orders               |
| Counter staff     | C1–C6      | Type the PIN, check the order, charge the Meal Plan (with a cash or MoMo top-up if short), print the coupon, take walk-up orders, see the day's orders, cancel or refund same day |
| Kitchen lead      | K1         | See portions left, add a pan, mark sold out, undo, add a dish with its photo                                                                                                      |
| Admin             | A1         | On four tabs: people and their accounts, the menu, the queue settings, and the timing log export                                                                                   |

**Key rules**

- Pay at the counter, not in the app. The balance is checked when ordering and again at the counter.
- Every student has GH₵ 110.00 a day; nothing carries over. An order can cost more than the balance: the Meal Plan pays what it can and the student pays the rest by cash or MoMo.
- One open order per student, one-time PIN (`482 19`). Stock goes down when an order is confirmed and comes back if it is cancelled or expires.
- The virtual queue starts when the wait is over 5 minutes; "come now" is sent at 3 people left; unpaid orders expire after 45 minutes, or 15 minutes after the alert. All are admin settings.
- An order can never be charged twice.

**Simulated on purpose:** the Meal Plan lives in our own database, behind one module (`server/src/mealplan/`), so it can be connected to Ashesi's real system without changing any screen.

---

## How it works

```
STUDENT (phone)                 HALLMARK (one live coordinator)            STAFF
S3 pick food ◄────────────────── menu + portions left (live) ◄──────────── K1 kitchen: +20, sold out
S4 confirm ────────────────────► hold food, give PIN + ticket
S7 "7 ahead" ◄────────────────── every charge / cancel / expiry: recount
"come now" alert ◄────────────── call anyone with ≤ 3 ahead
walk to counter ───────────────────────────────────────────────────────► C1 type PIN
                                 re-check balance, charge once ◄────────── C2 check, Enter
                                 order PAID, queue moves up ─────────────► C3 coupon prints
```

All live state (queue, stock, PINs) runs through one Cloudflare Durable Object, `Hallmark`, which handles every change one at a time: two students can't get the last portion, and two orders can't get the same PIN. Screens update over a WebSocket; there is no polling.

| Layer    | Choice                                                                |
| -------- | --------------------------------------------------------------------- |
| App      | React, Vite, TypeScript, Tailwind CSS; installable as a web app (PWA) |
| API      | Hono on Cloudflare Workers                                            |
| Database | Cloudflare D1 (SQLite) with Drizzle ORM; money in whole pesewas       |
| Rules    | `packages/core`: plain TypeScript and Zod, shared by the app and API  |
| Alerts   | Web Push from a service worker, plus an in-app alert                  |
| Printing | The browser's print, with an 80 mm coupon layout                      |

Everything runs on Cloudflare's free tier.

---

## Repository

```
packages/core/            the rules: order, PIN, stock, balance, queue, expiry (no Cloudflare, no React)
server/                   the API and Hallmark (Cloudflare Worker), migrations, seed data, scripts
client/                   the web app: landing page and screens for each role
e2e/                      end-to-end browser tests
people/example.csv        the format for importing accounts
HungerBytes_Dev_Handoff/  the Figma design: screens and colour tokens
```

---

## Running it locally

You need Node.js 20+ and Git.

```bash
git clone https://github.com/MatthewTuurozeeng/hungerbytes.git && cd hungerbytes
npm install
npm run db:migrate:local -w server   # create the local database
npm run db:seed:local -w server      # demo accounts, menu and dish photos
npm run dev                          # open http://localhost:5173
```

Demo accounts (local only; password `demo1234`): `ama`, `kofi`, `esi` (students), `ben` (counter), `akos` (kitchen), `admin`.

---

## Features

Code comments, tests and commits refer to features by number; "fix 7" and the like are fixes from our heuristic evaluation.

| No. | Feature                                                   | No. | Feature                                            |
| --- | --------------------------------------------------------- | --- | -------------------------------------------------- |
| F1  | Core rules                                                | F9  | Virtual queue                                      |
| F2  | Database and seed data                                    | F10 | "Come now" alerts                                  |
| F3  | Login, roles, first-login password                        | F11 | Expiry of unpaid orders                            |
| F4  | Live connection (Hallmark)                                | F12 | Walk-up orders                                     |
| F5  | Menu, search, favourites, photos, kitchen stock           | F13 | Admin                                              |
| F6  | Ordering: quantities, PIN, takeout, top-up                | F14 | Installable app, offline PIN, accessibility        |
| F7  | Edit and cancel                                           | F15 | Rush simulator, security, health, backups          |
| F8  | Counter: find, check, charge, print                       | F16 | Order history                                      |

---

## Tests

About 430 automated tests, all passing:

| Suite        | Command        | What it covers                                                                  |
| ------------ | -------------- | ------------------------------------------------------------------------------- |
| Rules (144)  | `npm test`     | Every rule in `packages/core`: queue, expiry, stock, balance, PINs              |
| Server (203) | `npm test`     | API routes, role checks, Hallmark, security, bad input                          |
| Browser (86) | `npm run e2e`  | Every feature end to end, role access, accessibility (axe), offline PIN         |
| Lunch rush   | `npm run rush` | 40 simulated students: nobody called twice, no double charge, no negative stock |

`npm run e2e` runs its own app and database, so it never touches your local data. Run `npm run typecheck` and `npm run lint` too before pushing.

**With people:** in mock counter sessions (29 Nov to 9 Dec 2026), once staff had practised, the median time at the counter was 10 s (7 orders), down from about 45 s at first. From "come now" to paid, walking included, the median was about 3 minutes (17 orders). These were small groups, not a lunch rush.

---

## Deploying

```bash
npm run backup                         # save the live database to backups/
npm run db:migrate:remote -w server    # only if there are new migrations
npm run deploy                         # build the app and deploy to Cloudflare
```

Deploying is by hand, from a computer signed in with `npx wrangler login`; pushing to GitHub does not deploy.

- **Accounts:** add one person on A1 · People, or a list with `npm run people -- --remote people/roster.csv` (copy `people/example.csv`). Each gets a short password they replace at first login; hand them out privately and delete the logins file.
- **Passwords:** `npm run set-password -w server -- --remote <username>` gives an account a new random password.
- **Push keys:** the VAPID keys are Cloudflare secrets (`npm run vapid -w server` makes them). Keep the same pair: new keys stop every saved alert.

---

## Status and next steps

**Still open**

- The Meal Plan is simulated, not connected to Ashesi's system.
- iPhone alerts need the app on the Home Screen (Apple's rule, iOS 16.4 or later). The app shows the steps; without them, the open app still shows a full-screen alert.
- Refunds work on the same day only, because the Meal Plan is a daily amount.
- Tested with small groups, not a real lunch rush.

**What we would do next**

- Connect the real Meal Plan system.
- Publish a native app, so iPhone alerts need no set-up.
- Add a kitchen screen for incoming orders.
- Run a full lunch-rush trial at Hallmark.
