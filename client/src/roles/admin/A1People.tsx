import {
  DAILY_MEAL_PLAN_PESEWAS,
  MAX_TOPUP_PESEWAS,
  PersonBody,
  ROLES,
  formatGhs,
  type Person,
  type Role,
} from "@hungerbytes/core";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ApiError, api } from "../../lib/api";
import { useSession } from "../../lib/session";
import { Button, Chip, Notice } from "../../ui";
import { toPesewas } from "../kitchen/AddDish";

const ROLE_LABEL: Record<Role, string> = {
  student: "Student",
  counter: "Counter",
  kitchen: "Kitchen",
  admin: "Admin",
};
const field =
  "h-11 w-full rounded-button border-[1.5px] border-line-strong bg-surface px-3 text-body focus-visible:outline-2 focus-visible:outline-info";

/** A password just made. It is never shown again. */
interface Login {
  person: Person;
  password: string;
}

/** What just happened to one person, shown in their own row. */
type Result =
  | { kind: "login"; login: Login }
  | { kind: "done"; text: string }
  | { kind: "error"; text: string };

type Filter = "all" | Role | "off";
const FILTER_LABEL: Record<Filter, string> = {
  all: "Everyone",
  student: "Students",
  counter: "Counter",
  kitchen: "Kitchen",
  admin: "Admins",
  off: "Turned off",
};

/**
 * A1 · People: add someone, give a new password, top up a Meal Plan, turn an
 * account off. A password is shown once, to hand over; they replace it at
 * their first login. Search and the role filters narrow the list; what an
 * action did shows in that person's row, where the admin is looking.
 */
export function A1People() {
  const { user } = useSession();
  const [people, setPeople] = useState<Person[] | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [adding, setAdding] = useState(false);
  /** The person just added, with their first password. */
  const [login, setLogin] = useState<Login | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** What the last action did, for that person's row. */
  const [result, setResult] = useState<{ id: string; result: Result } | null>(null);

  const load = useCallback(() => {
    api<{ people: Person[] }>("/admin/people")
      .then((r) => setPeople(r.people))
      .catch(() => setError("Couldn't load the people. Reload the page to try again."));
  }, []);
  useEffect(load, [load]);

  function clear() {
    setError(null);
    setResult(null);
    setLogin(null);
  }

  async function act(p: Person, path: string, method: string, body: unknown, message?: string) {
    clear();
    try {
      const r = await api<{ person: Person; password?: string }>(`/admin/people/${p.id}${path}`, {
        method,
        body: JSON.stringify(body),
      });
      setPeople((all) => all?.map((x) => (x.id === p.id ? r.person : x)) ?? null);
      if (r.password) {
        setResult({
          id: p.id,
          result: { kind: "login", login: { person: r.person, password: r.password } },
        });
      } else if (message) {
        setResult({ id: p.id, result: { kind: "done", text: message } });
      }
      return true;
    } catch {
      setResult({
        id: p.id,
        result: { kind: "error", text: "That didn't save. Check the connection and try again." },
      });
      return false;
    }
  }

  const inFilter = (p: Person, f: Filter) =>
    f === "all" ? true : f === "off" ? p.disabled : p.role === f;
  const text = search.trim().toLowerCase();
  const shown = people?.filter(
    (p) =>
      inFilter(p, filter) &&
      [p.name.toLowerCase(), p.username, p.studentId, p.role].some((v) => v?.includes(text)),
  );
  const filters = (["all", ...ROLES, "off"] as Filter[]).filter(
    (f) => f === "all" || f === filter || people?.some((p) => inFilter(p, f)),
  );

  return (
    <section aria-labelledby="a1-people" className="card flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h2 id="a1-people" className="font-display text-bar font-bold">
          People
        </h2>
        {!adding && (
          <Button
            variant="secondary"
            onClick={() => {
              clear();
              setAdding(true);
            }}
          >
            + Add a person
          </Button>
        )}
      </div>
      <p className="text-caption text-muted">
        Everyone gets a password to log in with the first time, then chooses their own. Students
        have {formatGhs(DAILY_MEAL_PLAN_PESEWAS)} a day; what is left is not carried over.
      </p>

      {adding && (
        <AddPerson
          onCancel={() => setAdding(false)}
          onAdded={(added) => {
            setAdding(false);
            setLogin(added);
            load();
          }}
        />
      )}
      {login && <LoginCard login={login} onDone={() => setLogin(null)} />}
      {error && (
        <p role="alert" className="text-body font-semibold text-warn">
          {error}
        </p>
      )}

      <label className="flex flex-col gap-1 text-caption font-semibold">
        Find a person
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Name, student ID or username"
          className={field}
        />
      </label>
      {people && (
        <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
          {filters.map((f) => {
            const count = people.filter((p) => inFilter(p, f)).length;
            return (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                className={`h-11 rounded-button border-[1.5px] px-3 text-body font-semibold focus-visible:outline-2 focus-visible:outline-info ${
                  filter === f ? "border-ink bg-ink text-on-dark" : "border-line-strong bg-surface"
                }`}
              >
                {FILTER_LABEL[f]} <span className="font-normal">({count})</span>
              </button>
            );
          })}
        </div>
      )}
      {!people && !error && <p className="text-muted">Loading…</p>}
      {shown?.length === 0 && (
        <p className="text-muted">
          Nobody matches.{" "}
          {(text || filter !== "all") && (
            <button
              type="button"
              className="font-semibold text-info underline"
              onClick={() => {
                setSearch("");
                setFilter("all");
              }}
            >
              Show everyone
            </button>
          )}
        </p>
      )}
      <ul className="flex flex-col gap-2" aria-label="People">
        {shown?.map((p) => (
          <PersonRow
            key={p.id}
            person={p}
            own={p.id === user?.id}
            result={result?.id === p.id ? result.result : null}
            onCloseResult={() => setResult(null)}
            onPassword={() => act(p, "/password", "POST", {})}
            onTopUp={(id, amountPesewas) =>
              act(
                p,
                "/topup",
                "POST",
                { id, amountPesewas },
                `${formatGhs(amountPesewas)} added to ${p.name}'s Meal Plan for today.`,
              )
            }
            onDisable={(disabled) =>
              act(
                p,
                "",
                "PATCH",
                { disabled },
                disabled
                  ? `${p.name}'s account is off and signed out.`
                  : `${p.name}'s account is back on.`,
              )
            }
          />
        ))}
      </ul>
    </section>
  );
}

function PersonRow({
  person: p,
  own,
  result,
  onCloseResult,
  onPassword,
  onTopUp,
  onDisable,
}: {
  person: Person;
  own: boolean;
  result: Result | null;
  onCloseResult(): void;
  onPassword(): Promise<boolean>;
  onTopUp(id: string, amountPesewas: number): Promise<boolean>;
  onDisable(disabled: boolean): Promise<boolean>;
}) {
  const [asking, setAsking] = useState<"password" | "off" | "topup" | null>(null);
  const [amount, setAmount] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Kept while a top-up is retried, so it is never added twice.
  const [topUpId, setTopUpId] = useState(() => crypto.randomUUID());

  async function run(action: () => Promise<boolean>) {
    setBusy(true);
    const ok = await action();
    setBusy(false);
    if (ok) setAsking(null);
    return ok;
  }

  async function topUp(e: FormEvent) {
    e.preventDefault();
    const pesewas = toPesewas(amount);
    if (pesewas === null || pesewas < 100 || pesewas > MAX_TOPUP_PESEWAS) {
      return setProblem("Type an amount of at least 1, e.g. 50 or 12.50.");
    }
    setProblem(null);
    if (await run(() => onTopUp(topUpId, pesewas))) {
      setAmount("");
      setTopUpId(crypto.randomUUID());
    }
  }

  return (
    <li
      aria-label={p.name}
      className={`flex flex-col gap-2 rounded-card border-[1.5px] border-line p-3 ${
        p.disabled ? "bg-disabled" : "bg-surface"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-40 flex-col">
          <span className="text-body font-semibold">{p.name}</span>
          <span className="text-caption text-muted">
            {ROLE_LABEL[p.role]} · {p.studentId ? `${p.studentId} · ` : ""}
            {p.username}
          </span>
        </div>
        <span className="flex flex-wrap gap-2">
          {p.balancePesewas !== null && (
            <Chip tone={p.balancePesewas > 0 ? "good" : "warn"}>{formatGhs(p.balancePesewas)}</Chip>
          )}
          {p.disabled ? (
            <Chip tone="warn">Off</Chip>
          ) : (
            p.mustChangePassword && <Chip tone="info">Not logged in yet</Chip>
          )}
        </span>
      </div>

      {own ? (
        <p className="text-caption text-muted">This is you.</p>
      ) : asking === "topup" ? (
        <form onSubmit={topUp} noValidate className="flex flex-wrap items-end gap-2">
          <label className="flex flex-1 flex-col gap-1 text-caption font-semibold">
            Add to today's Meal Plan, GH₵
            <input
              inputMode="decimal"
              autoFocus
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                // Another amount is another top-up.
                setTopUpId(crypto.randomUUID());
                setProblem(null);
              }}
              className={field}
            />
          </label>
          <Button type="submit" disabled={busy || !amount.trim()}>
            Add
          </Button>
          <Button type="button" variant="secondary" onClick={() => setAsking(null)} disabled={busy}>
            Back
          </Button>
          {problem && (
            <p role="alert" className="basis-full text-caption font-semibold text-warn">
              {problem}
            </p>
          )}
        </form>
      ) : asking ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="basis-full text-caption">
            {asking === "password"
              ? `${p.name} will be signed out and need the new password.`
              : `${p.name} will be signed out and can't log in until you turn the account on.`}
          </p>
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => run(asking === "password" ? onPassword : () => onDisable(true))}
          >
            {asking === "password" ? "Yes, new password" : "Yes, turn off"}
          </Button>
          <Button variant="secondary" onClick={() => setAsking(null)} disabled={busy}>
            Back
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {p.disabled ? (
            <Button variant="secondary" disabled={busy} onClick={() => run(() => onDisable(false))}>
              Turn on
            </Button>
          ) : (
            <>
              {p.balancePesewas !== null && (
                <Button variant="secondary" onClick={() => setAsking("topup")}>
                  Top up
                </Button>
              )}
              <Button variant="secondary" onClick={() => setAsking("password")}>
                New password
              </Button>
              <Button variant="danger" onClick={() => setAsking("off")}>
                Turn off
              </Button>
            </>
          )}
        </div>
      )}
      {result?.kind === "login" ? (
        <LoginCard login={result.login} onDone={onCloseResult} />
      ) : result?.kind === "done" ? (
        <Notice onClose={onCloseResult}>{result.text}</Notice>
      ) : result?.kind === "error" ? (
        <Notice tone="warn" alert onClose={onCloseResult}>
          {result.text}
        </Notice>
      ) : null}
    </li>
  );
}

/** The login to hand over, shown once. */
function LoginCard({ login, onDone }: { login: Login; onDone(): void }) {
  return (
    <div role="status" className="flex flex-col gap-2 rounded-card bg-good-tint p-3 text-body">
      <p className="font-semibold text-good">
        Give {login.person.name} these privately. The password is shown only now.
      </p>
      <p>
        Log in with: <b>{login.person.studentId ?? login.person.username}</b>
      </p>
      <p>
        Password: <b className="font-mono text-bar">{login.password}</b>
      </p>
      <span>
        <Button variant="secondary" onClick={onDone}>
          Done
        </Button>
      </span>
    </div>
  );
}

function AddPerson({ onAdded, onCancel }: { onAdded(login: Login): void; onCancel(): void }) {
  const [role, setRole] = useState<Role>("student");
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [studentId, setStudentId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const student = role === "student";

  async function submit(e: FormEvent) {
    e.preventDefault();
    const parsed = PersonBody.safeParse({
      role,
      name,
      username,
      studentId: student ? studentId : null,
    });
    if (!parsed.success) {
      const first = parsed.error.issues[0]!.message;
      return setError(`${first[0]!.toUpperCase()}${first.slice(1)}.`);
    }
    setBusy(true);
    setError(null);
    try {
      onAdded(
        await api<Login>("/admin/people", { method: "POST", body: JSON.stringify(parsed.data) }),
      );
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "";
      setError(
        code === "username_taken"
          ? "Someone already has that username."
          : code === "student_id_taken"
            ? "Someone already has that student ID."
            : "That didn't save. Check the connection and try again.",
      );
      setBusy(false);
    }
  }

  const input = (label: string, value: string, set: (v: string) => void, more = {}) => (
    <label className="flex flex-col gap-1 text-caption font-semibold">
      {label}
      <input
        value={value}
        onChange={(e) => {
          set(e.target.value);
          setError(null);
        }}
        className={field}
        autoComplete="off"
        {...more}
      />
    </label>
  );

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label="Add a person"
      className="flex flex-col gap-3 rounded-card border-[1.5px] border-line p-3"
    >
      <div role="group" aria-label="Role" className="flex flex-wrap gap-2">
        {ROLES.map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={role === r}
            onClick={() => setRole(r)}
            className={`h-11 rounded-button border-[1.5px] px-4 text-body font-semibold focus-visible:outline-2 focus-visible:outline-info ${
              role === r ? "border-ink bg-ink text-on-dark" : "border-line-strong bg-surface"
            }`}
          >
            {ROLE_LABEL[r]}
          </button>
        ))}
      </div>
      {input("Full name", name, setName)}
      {input("Username", username, setUsername, { autoCapitalize: "none", spellCheck: false })}
      {student && input("Student ID, 8 digits", studentId, setStudentId, { inputMode: "numeric" })}
      {student && (
        <p className="text-caption text-muted">
          Meal Plan: {formatGhs(DAILY_MEAL_PLAN_PESEWAS)} every day.
        </p>
      )}
      {error && (
        <p role="alert" className="text-body font-semibold text-warn">
          {error}
        </p>
      )}
      <div className="flex gap-3">
        <Button type="submit" disabled={busy} aria-busy={busy}>
          {busy ? "Adding…" : "Add person"}
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
