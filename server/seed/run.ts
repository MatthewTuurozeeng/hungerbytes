/**
 * Load demo data into D1, with the dish photos in seed/photos.
 *   npm run db:seed:local -w server    (the local database used by `wrangler dev`)
 *   npm run db:seed:remote -w server   (the deployed database)
 * --no-photos leaves the photos out (the end-to-end tests start from the drawings).
 * Any other option, such as --persist-to <dir>, is passed on to wrangler.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { accraDate } from "../src/db";
import { strongPassword } from "../scripts/passwords";
import { DEMO_MENU } from "./data";
import { buildPhotoSql, buildSeedSql } from "./sql";

const [target, ...rest] = process.argv.slice(2);
const photos = !rest.includes("--no-photos");
const wranglerArgs = rest.filter((a) => a !== "--no-photos");
if (target !== "--local" && target !== "--remote") {
  console.error("Usage: tsx seed/run.ts --local | --remote");
  process.exit(1);
}

const serverDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const file = join(serverDir, ".wrangler", "seed.sql");
const today = accraDate();

// The deployed app is on the internet: its accounts never get the public
// demo password. Set HB_DEMO_PASSWORD to choose one, or one is made up.
const password =
  target === "--remote" ? (process.env.HB_DEMO_PASSWORD ?? strongPassword()) : undefined;
if (password !== undefined && password.length < 12) {
  console.error("HB_DEMO_PASSWORD must be at least 12 characters.");
  process.exit(1);
}
const statements = await buildSeedSql(today, password);
if (photos) {
  const dir = join(serverDir, "seed", "photos");
  const ids = new Set(DEMO_MENU.map((m) => m.id));
  const files = readdirSync(dir).filter((f) => f.endsWith(".jpg") && ids.has(f.slice(0, -4)));
  statements.push(
    ...buildPhotoSql(
      files.map((f) => ({
        itemId: f.slice(0, -4),
        base64: readFileSync(join(dir, f)).toString("base64"),
      })),
    ),
  );
}
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, statements.join("\n") + "\n");

console.log(`Seeding ${target.slice(2)} database for ${today} (${statements.length} statements)…`);
execFileSync(
  "npx",
  ["wrangler", "d1", "execute", "hungerbytes", target, "--file", file, "--yes", ...wranglerArgs],
  {
    cwd: serverDir,
    stdio: "inherit",
  },
);

if (password !== undefined) {
  console.log(
    `\nNew accounts in the deployed database have the password:\n\n    ${password}\n\n` +
      "Save it somewhere safe now; it is not stored anywhere. Accounts that already existed\n" +
      "keep their password: change them with `npm run set-password -w server -- --remote`.",
  );
}
