import { MIN_PASSWORD } from "@hungerbytes/core";
import { useState, type FormEvent } from "react";
import { ApiError } from "../lib/api";
import { useSession } from "../lib/session";
import { Button } from "../ui";

const field = "min-h-11 rounded-button border-[1.5px] border-line-strong bg-surface px-3 text-body";

/** S1b · First login: replace the password the admin handed over, before anything else. */
export function S1bChoosePassword() {
  const { user, choosePassword, logout } = useSession();
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (password.length < MIN_PASSWORD) {
      return setError(`Use at least ${MIN_PASSWORD} characters.`);
    }
    if (password !== again) return setError("The two passwords are not the same.");
    setBusy(true);
    setError(null);
    try {
      await choosePassword(password);
    } catch (err) {
      setBusy(false);
      // Signed out, or given another password meanwhile: log in again.
      if (err instanceof ApiError && (err.status === 401 || err.status === 409)) return logout();
      setError("That didn't save. Check your connection and try again.");
    }
  }

  return (
    <main className="screen-phone justify-center">
      <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
        <h1 className="font-display text-screen font-bold">Choose your own password</h1>
        <p className="text-muted">
          Welcome, {user?.displayName}. Replace the password you were given with one only you know:
          at least {MIN_PASSWORD} characters. A few words together are easy to remember.
        </p>
        {error && (
          <div
            role="alert"
            className="rounded-card border-[1.5px] border-warn bg-warn-tint p-3 text-caption text-warn"
          >
            {error}
          </div>
        )}
        {/* For password managers: whose password this is. */}
        <input
          type="text"
          name="username"
          autoComplete="username"
          value={user?.username ?? ""}
          readOnly
          hidden
        />
        <label className="flex flex-col gap-1.5">
          <span className="text-body font-semibold">New password</span>
          <input
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={field}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-body font-semibold">New password again</span>
          <input
            type="password"
            autoComplete="new-password"
            value={again}
            onChange={(e) => setAgain(e.target.value)}
            className={field}
          />
        </label>
        <Button type="submit" full disabled={busy || !password || !again}>
          {busy ? "Saving…" : "Save and continue"}
        </Button>
        <Button type="button" variant="secondary" full onClick={logout}>
          Log out
        </Button>
      </form>
    </main>
  );
}
