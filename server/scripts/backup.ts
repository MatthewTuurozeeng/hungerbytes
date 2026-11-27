/**
 * npm run backup: export the whole database to backups/hungerbytes-<date>-<time>.sql
 * (F15, before each demo). The deployed database by default; --local for the
 * one `npm run dev` uses. backups/ is not committed.
 *
 * To restore: wrangler d1 execute hungerbytes --remote --file backups/<file>.sql
 * (into an empty database), then POST /api/admin/live/reload.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { accraDate } from "../src/db";

const local = process.argv.includes("--local");
const serverDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(serverDir, "..", "backups");
mkdirSync(dir, { recursive: true });

const time = new Date().toISOString().slice(11, 16).replace(":", "");
const file = join(dir, `hungerbytes-${local ? "local-" : ""}${accraDate()}-${time}.sql`);

console.log(`Exporting the ${local ? "local" : "deployed"} database…`);
execFileSync(
  "npx",
  ["wrangler", "d1", "export", "hungerbytes", local ? "--local" : "--remote", "--output", file],
  { cwd: serverDir, stdio: "inherit" },
);
console.log(`Saved ${file} (${Math.round(statSync(file).size / 1024)} KB).`);
