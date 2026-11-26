import { drizzle } from "drizzle-orm/d1";
import * as schema from "./schema";

export { schema };

/** A typed Drizzle client over the D1 binding. Cheap to create per request. */
export function getDb(d1: D1Database) {
  return drizzle(d1, { schema });
}

export type Db = ReturnType<typeof getDb>;

/** Today's date in Accra (UTC+0, no daylight saving), "YYYY-MM-DD". */
export function accraDate(at: Date = new Date()): string {
  return at.toISOString().slice(0, 10);
}
