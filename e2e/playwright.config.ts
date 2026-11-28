import { defineConfig, devices } from "@playwright/test";

const root = new URL("..", import.meta.url).pathname;
const E2E_BASE = "http://localhost:5174";

export default defineConfig({
  testDir: "./tests",
  globalSetup: "./global-setup.ts",
  fullyParallel: false,
  // One test database and one Hallmark are shared by every test, and some tests
  // reset today's orders, so files run one after another.
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: E2E_BASE,
    trace: "retain-on-failure",
  },
  projects: [
    // Students use phones; staff use the counter desktop. Both are covered.
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  // Its own app and database (server/.wrangler/e2e, ports 5174 and 8788), apart
  // from `npm run dev`: the tests reset orders, stock and photos as they go, and
  // that must never touch what the team has entered locally.
  webServer: {
    command:
      'npx concurrently -k -n server,client "npm run dev:e2e -w server" ' +
      '"HB_E2E=1 npm run dev -w client -- --port 5174 --strictPort --bypass-lock"',
    cwd: root,
    url: `${E2E_BASE}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
