import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { ApiError } from "../lib/api";
import { ADMIN_EMAIL, passwordRequestLink } from "../lib/contact";
import { HOME, useSession } from "../lib/session";
import { Button } from "../ui";
import { BrandName } from "../ui/BrandName";

/** S1 · Log in. One page for every role; the account decides where you land. */
export function S1Login() {
  const { login } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const user = await login(username, password);
      const from = (location.state as { from?: string } | null)?.from;
      // Go back to the page they asked for, if it belongs to their role.
      const home = HOME[user.role];
      navigate(from && (home === "/" ? !isStaffPath(from) : from.startsWith(home)) ? from : home, {
        replace: true,
      });
    } catch (err) {
      setError(messageFor(err));
      // Locked out or turned off: typing again won't help, so show who can.
      if (err instanceof ApiError && ["too_many_attempts", "account_off"].includes(err.code)) {
        setHelp(true);
      }
      setPassword("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="screen-phone relative justify-center">
      <Link
        to="/"
        className="absolute top-4 left-5 inline-flex min-h-11 items-center gap-1 rounded-button px-2 text-body font-semibold text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-info"
      >
        ← HungerBytes
      </Link>
      <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
        <h1 className="text-center font-display text-[40px] leading-tight font-bold">
          <BrandName />
        </h1>
        <p className="mb-2 text-center text-muted">Order ahead at Hallmark</p>

        {error && (
          <div
            role="alert"
            className="rounded-card border-[1.5px] border-warn bg-warn-tint p-3 text-caption text-warn"
          >
            {error}
          </div>
        )}

        <label className="flex flex-col gap-1.5">
          <span className="text-body font-semibold">Student ID or username</span>
          <input
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="min-h-11 rounded-button border-[1.5px] border-line-strong bg-surface px-3 text-body"
          />
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-body font-semibold">Password</span>
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="min-h-11 rounded-button border-[1.5px] border-line-strong bg-surface px-3 text-body"
          />
        </label>

        <Button type="submit" full disabled={busy || !username.trim() || !password}>
          {busy ? "Logging in…" : "Log in"}
        </Button>
        <p className="text-center text-caption text-muted">Your Meal Plan is linked already.</p>
        <button
          type="button"
          aria-expanded={help}
          aria-controls="s1-help"
          onClick={() => setHelp((h) => !h)}
          className="min-h-11 rounded-button text-body font-semibold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-info"
        >
          Forgot your password?
        </button>
        <section id="s1-help" aria-label="Log-in help" hidden={!help} className="card text-body">
          <p>
            Ask the Hallmark Staff in person with your ID card, or email them your name and student
            ID from your Ashesi email. Do not send your password.
          </p>
          <a
            href={passwordRequestLink}
            className="mt-3 flex min-h-11 items-center justify-center rounded-button border-[1.5px] border-line-strong px-3 py-2 text-center font-bold break-all focus-visible:outline-2 focus-visible:outline-info"
          >
            Email {ADMIN_EMAIL}
          </a>
        </section>
      </form>
    </main>
  );
}

function isStaffPath(p: string) {
  return /^\/(counter|kitchen|admin)(\/|$)/.test(p);
}

function messageFor(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === "wrong_credentials") {
      const left = Number(err.body.attemptsLeft);
      return left > 0 && left <= 2
        ? `That ID or password is not right. ${left} ${left === 1 ? "try" : "tries"} left before a 5-minute wait.`
        : "That ID or password is not right. Check it and try again.";
    }
    if (err.code === "account_off") {
      return "This account is turned off. The Staff at Hallmark can turn it back on.";
    }
    if (err.code === "too_many_requests") {
      return "Too many logins from this network just now. Wait a minute and try again.";
    }
    if (err.code === "too_many_attempts") {
      const min = Math.max(1, Math.ceil(Number(err.body.retryAfterSec) / 60));
      return `Too many tries. Wait ${min} ${min === 1 ? "minute" : "minutes"} and try again.`;
    }
  }
  return "Could not log in. Check your connection and try again.";
}
