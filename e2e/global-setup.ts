import { execSync } from "node:child_process";
import { E2E_DB } from "./tests/helpers";

/**
 * Make sure the test database (server/.wrangler/e2e, not the one `npm run dev`
 * uses) exists and has the demo data before any test runs. No photos: the
 * tests start from the drawings.
 */
export default function globalSetup() {
  const cwd = new URL("..", import.meta.url).pathname;
  const run = (cmd: string) => execSync(cmd, { cwd, stdio: "inherit" });
  run(`npm run db:migrate:local -w server -- ${E2E_DB}`);
  run(`npm run db:seed:local -w server -- --no-photos ${E2E_DB}`);
  // Clear any login lock left by an earlier run.
  run(`npm run db:query:local -w server -- "DELETE FROM login_attempts" ${E2E_DB}`);
}
