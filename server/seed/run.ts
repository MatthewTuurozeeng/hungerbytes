/**
 * Load demo data into D1.
 *   npm run db:seed:local -w server    (the local database used by `wrangler dev`)
 *   npm run db:seed:remote -w server   (the deployed database)
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { accraDate } from "../src/db";
import { strongPassword } from "../scripts/passwords";
import { buildSeedSql } from "./sql";

const target = process.argv[2];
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
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, statements.join("\n") + "\n");

console.log(`Seeding ${target.slice(2)} database for ${today} (${statements.length} statements)…`);
execFileSync("npx", ["wrangler", "d1", "execute", "hungerbytes", target, "--file", file, "--yes"], {
  cwd: serverDir,
  stdio: "inherit",
});

if (password !== undefined) {
  console.log(
    `\nNew accounts in the deployed database have the password:\n\n    ${password}\n\n` +
      "Save it somewhere safe now; it is not stored anywhere. Accounts that already existed\n" +
      "keep their password: change them with `npm run set-password -w server -- --remote`.",
  );
}
