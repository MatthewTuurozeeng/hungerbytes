import { DAILY_MEAL_PLAN_PESEWAS } from "@hungerbytes/core";
import { hashPassword } from "../src/auth/password";
import { DEMO_MENU, DEMO_PASSWORD, DEMO_SETTINGS, DEMO_USERS } from "./data";

/** Quote a value for SQL. For the seed and the roster import, never for a request. */
export function q(v: string | number | boolean | null): string {
  if (v === null) return "NULL";
  if (typeof v === "number") return String(v);
  if (typeof v === "boolean") return v ? "1" : "0";
  return `'${v.replace(/'/g, "''")}'`;
}

function insert(table: string, row: Record<string, string | number | boolean | null>): string {
  const cols = Object.keys(row);
  return `INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map((c) => q(row[c] ?? null)).join(", ")}) ON CONFLICT DO NOTHING;`;
}

/**
 * SQL statements that load the demo data. Safe to run any number of times:
 * every insert is `ON CONFLICT DO NOTHING`, so it only fills in what is missing
 * and never overwrites balances, stock or settings changed since.
 *
 * @param today Accra date for today's stock, "YYYY-MM-DD".
 * @param password Every demo account's password: "demo1234" locally; never that in production.
 */
export async function buildSeedSql(
  today: string,
  password: string = DEMO_PASSWORD,
): Promise<string[]> {
  const out: string[] = [];

  for (const u of DEMO_USERS) {
    const { passwordHash, salt } = await hashPassword(password);
    out.push(
      insert("users", {
        id: u.id,
        username: u.username,
        display_name: u.displayName,
        student_id: u.studentId,
        role: u.role,
        password_hash: passwordHash,
        salt,
      }),
    );
    if (u.role === "student") {
      out.push(
        insert("meal_plan_accounts", {
          user_id: u.id,
          balance_pesewas: DAILY_MEAL_PLAN_PESEWAS,
          balance_date: today,
        }),
      );
    }
  }

  for (const m of DEMO_MENU) {
    out.push(
      insert("menu_items", {
        id: m.id,
        name: m.name,
        price_pesewas: m.pricePesewas,
        active: true,
        sort: m.sort,
        starting_portions: m.startingPortions,
        category: m.category,
        description: m.description,
      }),
    );
    out.push(
      insert("daily_stock", {
        date: today,
        item_id: m.id,
        portions_left: m.startingPortions,
        sold_out: false,
      }),
    );
  }

  for (const [key, value] of Object.entries(DEMO_SETTINGS)) {
    out.push(insert("settings", { key, value: String(value) }));
  }

  return out;
}

/**
 * The real photos in seed/photos (480 × 480 JPEGs), one per dish. Like the rest
 * of the seed, they only fill in what is missing: a photo the kitchen has taken
 * since is kept. A dish shows its photo once its image_version is 1 or more.
 *
 * The version comes from the photo's bytes (as a number below 2^31), never a
 * plain 1: photos are cached by URL for a year, and a reused ?v=1 would show a
 * phone the picture it cached before.
 */
export function buildPhotoSql(photos: { itemId: string; base64: string }[]): string[] {
  return photos.flatMap(({ itemId, base64 }) => [
    insert("menu_images", { item_id: itemId, content_type: "image/jpeg", data: base64 }),
    `UPDATE menu_items SET image_version = ${seedPhotoVersion(base64)} WHERE id = ${q(itemId)} AND image_version = 0;`,
  ]);
}

/** FNV-1a of the photo, kept above 2^30 so it never meets a small kitchen count. */
export function seedPhotoVersion(base64: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < base64.length; i++) {
    h ^= base64.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return 0x40000000 + (h % 0x3fffffff);
}
