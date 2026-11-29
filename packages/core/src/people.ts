import { z } from "zod";
import { ROLES, type Pesewas, type Role } from "./types";

/* Accounts: the roster import (`npm run people`) and the admin's People screen. */

/** A password someone chooses for themselves at first login. */
export const MIN_PASSWORD = 8;
/** The most a Meal Plan can be topped up by at once: GH₵ 10,000. */
export const MAX_TOPUP_PESEWAS = 10_000_00;

/** An Ashesi student ID: 8 digits, e.g. four digits and the class year. */
export const STUDENT_ID = /^\d{8}$/;
/** Has a letter, so a username can never be mistaken for a student ID at login. */
const USERNAME = /^(?=.*[a-z])[a-z0-9_.-]{2,64}$/;

/** One new account. Students have a student ID and the daily Meal Plan; staff have neither. */
export const PersonBody = z
  .object({
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(USERNAME, "username: 2 or more letters, numbers, dots or dashes, with a letter"),
    name: z.string().trim().min(2, "name is missing").max(60, "name is too long"),
    role: z.enum(ROLES, "role is student, counter, kitchen or admin"),
    studentId: z
      .string()
      .trim()
      .regex(STUDENT_ID, "student ID is 8 digits, e.g. 12342027")
      .nullable()
      .default(null),
  })
  .superRefine((p, ctx) => {
    if (p.role === "student" && p.studentId === null) {
      ctx.addIssue({
        code: "custom",
        path: ["studentId"],
        message: "a student needs a student ID",
      });
    }
    if (p.role !== "student" && p.studentId !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["studentId"],
        message: "only students have a student ID",
      });
    }
  });
export type PersonBody = z.output<typeof PersonBody>;

export const PersonPatchBody = z.object({ disabled: z.boolean() });
/** `id` is made by the screen, so the same top-up sent twice is only added once. */
export const TopUpBody = z.object({
  id: z.uuid(),
  amountPesewas: z.number().int().min(1_00).max(MAX_TOPUP_PESEWAS),
});
export const NewPasswordBody = z.object({ password: z.string().min(MIN_PASSWORD).max(256) });

/** A row of the People screen. */
export interface Person {
  id: string;
  username: string;
  name: string;
  studentId: string | null;
  role: Role;
  disabled: boolean;
  /** Still has the password they were given. */
  mustChangePassword: boolean;
  /** Students only. */
  balancePesewas: Pesewas | null;
}

/** Cells of a CSV (Excel, Numbers, Google Sheets): quotes, "" inside quotes, CRLF, a BOM. */
function cells(text: string): string[][] {
  const rows: string[][] = [[]];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const endCell = () => {
    rows.at(-1)!.push(cell.trim());
    cell = "";
  };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (src[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"' && cell.trim() === "") {
      cell = "";
      quoted = true;
    } else if (ch === ",") endCell();
    else if (ch === "\n") {
      endCell();
      rows.push([]);
    } else cell += ch;
  }
  endCell();
  return rows;
}

const COLUMNS = ["username", "name", "student_id", "role"] as const;

/**
 * Read a roster: a header with COLUMNS in any order, then a person per line.
 * Every problem is listed with its line, so a file is fixed in one go; with any
 * problem, nothing should be imported.
 */
export function parseRoster(text: string): { people: PersonBody[]; problems: string[] } {
  const people: PersonBody[] = [];
  const problems: string[] = [];
  const [header = [], ...rows] = cells(text);
  const at = (c: (typeof COLUMNS)[number]) => header.map((h) => h.toLowerCase()).indexOf(c);
  const missing = COLUMNS.filter((c) => at(c) === -1);
  if (missing.length) {
    return { people, problems: [`Line 1: the header needs ${missing.join(", ")}.`] };
  }

  const seen = new Map<string, number>();
  rows.forEach((row, i) => {
    const line = i + 2;
    if (row.every((c) => c === "")) return;
    if (row.length > header.length) {
      problems.push(`Line ${line}: too many columns (put a name with a comma in quotes).`);
      return;
    }
    const get = (c: (typeof COLUMNS)[number]) => row[at(c)] ?? "";
    const parsed = PersonBody.safeParse({
      username: get("username"),
      name: get("name"),
      role: get("role").toLowerCase(),
      studentId: get("student_id") || null,
    });
    if (!parsed.success) {
      problems.push(...parsed.error.issues.map((x) => `Line ${line}: ${x.message}.`));
      return;
    }
    const p = parsed.data;
    for (const key of [p.username, p.studentId]) {
      if (key === null) continue;
      const first = seen.get(key);
      if (first) problems.push(`Line ${line}: ${key} is already on line ${first}.`);
      else seen.set(key, line);
    }
    people.push(p);
  });
  if (!people.length && !problems.length) problems.push("The file has no people in it.");
  return { people, problems };
}

/** The live socket is closed with this code when the admin signs someone out. */
export const SIGNED_OUT_CODE = 4003;
