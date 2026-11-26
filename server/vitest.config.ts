import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-pool-workers";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const here = dirname(fileURLToPath(import.meta.url));

// Tests run inside workerd (the real Workers runtime) with a fresh, isolated
// local D1 per test file. Migrations are applied in test/setup.ts.
export default defineConfig(async () => {
  const migrations = await readD1Migrations(join(here, "drizzle"));
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: { bindings: { TEST_MIGRATIONS: migrations } },
      }),
    ],
    test: { setupFiles: ["./test/setup.ts"] },
  };
});
