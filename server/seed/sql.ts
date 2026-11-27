import { hashPassword } from "../src/auth/password";
import { DEMO_MENU, DEMO_PASSWORD, DEMO_SETTINGS, DEMO_USERS } from "./data";

/** Quote a value for SQL. Only used on our own seed data. */
function q(v: string | number | boolean | null): string {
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
    if (u.balance !== undefined) {
      out.push(insert("meal_plan_accounts", { user_id: u.id, balance_pesewas: u.balance }));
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
