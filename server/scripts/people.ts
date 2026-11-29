/**
 * npm run people -- --remote people/roster.csv     (or --local; add --check to only check the file)
 *
 * Create an account for everyone in a CSV (see people/example.csv). Each gets an
 * easy 6-character password, which they replace at their first login. The
 * logins are saved in people/ on this computer (never in git), to hand out
 * privately. Anyone who already has an account is left exactly as they are.
 * Any other option, such as --persist-to <dir>, is passed on to wrangler.
 */
import { parseRoster } from "@hungerbytes/core";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { q } from "../seed/sql";
import { hashPassword } from "../src/auth/password";
import { easyPassword } from "../src/people/easyPassword";

const serverDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const root = join(serverDir, "..");

function stop(message: string): never {
  console.error(message);
  process.exit(1);
}

const args = process.argv.slice(2);
const target = args.find((a) => a === "--local" || a === "--remote");
const csv = args.find((a) => a.toLowerCase().endsWith(".csv"));
const check = args.includes("--check");
const rest = args.filter((a) => a !== target && a !== csv && a !== "--check");
if (!target || !csv) stop("Usage: npm run people -- --local|--remote people/roster.csv [--check]");

// npm runs this in server/; the path is from where the command was typed.
const path = [resolve(process.env.INIT_CWD ?? root, csv), resolve(root, csv)].find(existsSync);
if (!path) stop(`No such file: ${csv}`);

const { people, problems } = parseRoster(readFileSync(path, "utf8"));
if (problems.length) stop(`Nothing was imported. Fix these first:\n  ${problems.join("\n  ")}`);

const d1 = (extra: string[]) =>
  execFileSync("npx", ["wrangler", "d1", "execute", "hungerbytes", target, ...rest, ...extra], {
    cwd: serverDir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });

const existing = (
  JSON.parse(d1(["--json", "--command", "SELECT username, student_id FROM users"])) as {
    results: { username: string; student_id: string | null }[];
  }[]
)[0]!.results;
const usernames = new Set(existing.map((u) => u.username));
const studentIds = new Set(existing.map((u) => u.student_id).filter((id) => id !== null));
const added = people.filter((p) => !usernames.has(p.username));
const clashes = added.filter((p) => p.studentId !== null && studentIds.has(p.studentId));
if (clashes.length) {
  stop(
    `Nothing was imported. These student IDs already belong to another account:\n  ${clashes
      .map((p) => `${p.studentId} (${p.username})`)
      .join("\n  ")}`,
  );
}

const kept = people.length - added.length;
if (kept) console.log(`${kept} already had an account and are left as they are.`);
if (check || !added.length) {
  console.log(check ? `The file is fine: ${added.length} to add.` : "Nobody to add.");
  process.exit(0);
}

const sql: string[] = [];
const logins = [["name", "role", "log_in_with", "username", "password"]];
for (const p of added) {
  const id = `u_${crypto.randomUUID()}`;
  const password = easyPassword();
  const { passwordHash, salt } = await hashPassword(password);
  const values = [id, p.username, p.name, p.studentId, p.role, passwordHash, salt, true];
  // Plain inserts: if someone took the username meanwhile, the whole file fails.
  sql.push(
    `INSERT INTO users (id, username, display_name, student_id, role, password_hash, salt, must_change_password) VALUES (${values.map(q).join(", ")});`,
  );
  if (p.role === "student") {
    sql.push(`INSERT INTO meal_plan_accounts (user_id) VALUES (${q(id)});`);
  }
  logins.push([p.name, p.role, p.studentId ?? p.username, p.username, password]);
}

const stamp = new Date().toISOString().slice(0, 19).replace(/\D/g, "-");
const loginsFile = join(root, "people", `logins-${target.slice(2)}-${stamp}.csv`);
const sqlFile = join(serverDir, ".wrangler", "people.sql");
mkdirSync(dirname(loginsFile), { recursive: true });
mkdirSync(dirname(sqlFile), { recursive: true });
// Saved before the accounts exist, so a password can't be lost; readable by you only.
const cell = (v: string) => (/[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
writeFileSync(loginsFile, logins.map((l) => l.map(cell).join(",")).join("\n") + "\n", {
  mode: 0o600,
});
writeFileSync(sqlFile, sql.join("\n") + "\n", { mode: 0o600 });
try {
  d1(["--file", sqlFile, "--yes"]);
} catch {
  stop(
    `The import failed (see above). ${loginsFile} lists the passwords it tried; run --check to see whether anyone was added.`,
  );
} finally {
  rmSync(sqlFile, { force: true }); // it holds password hashes
}
console.log(
  `${added.length} accounts added (${target.slice(2)}). Their logins are in\n  ${loginsFile}`,
);
