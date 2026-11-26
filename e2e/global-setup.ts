import { execSync } from "node:child_process";

/** Make sure the local database exists and has the demo data before any test runs. */
export default function globalSetup() {
  const cwd = new URL("..", import.meta.url).pathname;
  const run = (cmd: string) => execSync(cmd, { cwd, stdio: "inherit" });
  run("npm run db:migrate:local -w server");
  run("npm run db:seed:local -w server");
  // Clear any login lock left by manual testing.
  run(`npm run db:query:local -w server -- "DELETE FROM login_attempts"`);
}
