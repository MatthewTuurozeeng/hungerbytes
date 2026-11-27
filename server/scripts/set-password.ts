/**
 * npm run set-password -w server -- --remote [username …]
 *
 * Give accounts a new password, in the deployed database (--remote) or the
 * local one (--local). With no usernames, every staff account (counter,
 * kitchen, admin) gets one. Each new password is random, printed once and
 * stored nowhere; or set HB_NEW_PASSWORD (12+ characters) to choose it.
 * Their sessions end, so anyone signed in with the old password is signed out.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { hashPassword } from "../src/auth/password";
import { strongPassword } from "./passwords";

const args = process.argv.slice(2);
const target = args.find((a) => a === "--local" || a === "--remote");
const usernames = args.filter((a) => !a.startsWith("--"));
if (!target) {
  console.error("Usage: npm run set-password -w server -- --local|--remote [username …]");
  process.exit(1);
}
const chosen = process.env.HB_NEW_PASSWORD;
if (chosen !== undefined && chosen.length < 12) {
  console.error("HB_NEW_PASSWORD must be at least 12 characters.");
  process.exit(1);
}
const valid = /^[a-z0-9_.-]{1,64}$/;
for (const u of usernames) {
  if (!valid.test(u)) {
    console.error(`Not a username: ${u}`);
    process.exit(1);
  }
}

const serverDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const d1 = (extra: string[]) =>
  execFileSync("npx", ["wrangler", "d1", "execute", "hungerbytes", target, ...extra], {
    cwd: serverDir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  });

const where = usernames.length
  ? `username IN (${usernames.map((u) => `'${u}'`).join(", ")})`
  : "role IN ('counter', 'kitchen', 'admin')";
const found = (
  JSON.parse(d1(["--json", "--command", `SELECT id, username FROM users WHERE ${where}`])) as {
    results: { id: string; username: string }[];
  }[]
)[0]!.results;
if (found.length === 0) {
  console.error("No such accounts.");
  process.exit(1);
}

const lines: string[] = [];
const sql: string[] = [];
for (const u of found) {
  const password = chosen ?? strongPassword();
  const { passwordHash, salt } = await hashPassword(password);
  sql.push(
    `UPDATE users SET password_hash = '${passwordHash}', salt = '${salt}' WHERE id = '${u.id}';`,
    `DELETE FROM sessions WHERE user_id = '${u.id}';`,
    `DELETE FROM login_attempts WHERE username IN ('${u.username}', 'user:${u.id}');`,
  );
  lines.push(`  ${u.username.padEnd(12)} ${password}`);
}
const file = join(serverDir, ".wrangler", "set-password.sql");
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, sql.join("\n") + "\n");
try {
  d1(["--file", file, "--yes"]);
} finally {
  rmSync(file, { force: true }); // it holds password hashes
}
console.log(`New passwords (${target.slice(2)}), shown once; save them somewhere safe:\n`);
console.log(lines.join("\n"));
