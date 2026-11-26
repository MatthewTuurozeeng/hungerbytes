import { defineConfig } from "drizzle-kit";

// `npm run db:generate -w server` writes SQL migrations to drizzle/.
// Wrangler applies them: `npm run db:migrate:local -w server`.
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
});
