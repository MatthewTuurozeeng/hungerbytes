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
import { buildSeedSql } from "./sql";

const target = process.argv[2];
if (target !== "--local" && target !== "--remote") {
  console.error("Usage: tsx seed/run.ts --local | --remote");
  process.exit(1);
}

const serverDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const file = join(serverDir, ".wrangler", "seed.sql");
const today = accraDate();

const statements = await buildSeedSql(today);
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, statements.join("\n") + "\n");

console.log(`Seeding ${target.slice(2)} database for ${today} (${statements.length} statements)…`);
execFileSync("npx", ["wrangler", "d1", "execute", "hungerbytes", target, "--file", file, "--yes"], {
  cwd: serverDir,
  stdio: "inherit",
});
