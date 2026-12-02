import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-pool-workers";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { generateVapidKeys } from "./src/push/webpush";
import { pushSink } from "./test/push-sink";

const here = dirname(fileURLToPath(import.meta.url));

// Tests run inside workerd (the real Workers runtime) with a fresh, isolated
// local D1 per test file. Migrations are applied in test/setup.ts. Outgoing
// requests (Web Push) never leave the machine: test/push-sink.ts answers them.
export default defineConfig(async () => {
  const migrations = await readD1Migrations(join(here, "drizzle"));
  // A throwaway key pair for the tests' pushes (F10).
  const vapid = await generateVapidKeys();
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            VAPID_PUBLIC_KEY: vapid.publicKey,
            VAPID_PRIVATE_KEY: vapid.privateKey,
            VAPID_SUBJECT: "https://hungerbytes.test",
            // The tests log in far faster than people do; rate-limit.test.ts checks the limits.
            RATE_LIMIT: "off",
          },
          // Every fetch to the internet goes to a fake push service instead.
          outboundService: pushSink,
        },
      }),
    ],
    test: { setupFiles: ["./test/setup.ts"] },
  };
});
