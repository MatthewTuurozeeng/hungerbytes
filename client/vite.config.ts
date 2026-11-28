import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { createHash } from "node:crypto";
import { defineConfig, type Plugin } from "vite";

/**
 * F14: write `precache.json`, the list of every file in the build, for the
 * service worker (public/sw.js) to cache on install. Then the app opens with
 * no connection, and S5 shows the student's PIN on weak Wi-Fi. The version
 * changes with any file, so each deploy gets a fresh cache.
 */
function precacheList(): Plugin {
  return {
    name: "hungerbytes-precache-list",
    apply: "build",
    generateBundle(_options, bundle) {
      const files = Object.keys(bundle)
        .filter((f) => !f.endsWith(".map") && wanted(f))
        .sort();
      const hash = createHash("sha256");
      for (const f of files) {
        const out = bundle[f]!;
        hash.update(f).update(out.type === "chunk" ? out.code : out.source);
      }
      this.emitFile({
        type: "asset",
        fileName: "precache.json",
        source: JSON.stringify({ version: hash.digest("hex").slice(0, 12), files }),
      });
    },
  };
}

/**
 * Fonts: browsers only download the subsets a page uses, so cache just the
 * Latin ones (English and Ghanaian names) as woff2, not every alphabet twice.
 */
function wanted(file: string): boolean {
  if (!/\.(woff2?|ttf)$/.test(file)) return true;
  return file.endsWith(".woff2") && /-latin-(ext-)?\d{3}-/.test(file);
}

/** Set by the end-to-end tests, which run a second dev server beside `npm run dev`. */
const e2e = !!process.env.HB_E2E;

export default defineConfig({
  // Its own pre-bundle cache, so the two dev servers never rewrite each other's.
  cacheDir: e2e ? "node_modules/.vite-e2e" : undefined,
  plugins: [react(), tailwindcss(), precacheList()],
  server: {
    port: 5173,
    // `npm run dev` runs `wrangler dev` on 8787; ws: true is for /api/live (F4).
    // The end-to-end tests (HB_E2E=1) run their own on 8788, with their own database.
    proxy: { "/api": { target: `http://localhost:${e2e ? 8788 : 8787}`, ws: true } },
  },
});
