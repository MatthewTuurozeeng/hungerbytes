import { formatPin, type CounterOrder } from "@hungerbytes/core";
import { useRef, useState, type FormEvent } from "react";
import { ApiError, api } from "../../lib/api";
import { useKeys } from "../../lib/keys";
import { clock } from "../../lib/time";
import { Button, CloseButton } from "../../ui";
import { StaffBar } from "../../ui/StaffBar";
import { couponOutput, setCouponOutput, type CouponOutput } from "./couponPdf";

interface SearchResult {
  id: string;
  ticket: number;
  pin: string;
  name: string;
  studentId: string | null;
  totalPesewas: number;
}

/** C5 errors shown on C1: a title and what to do next. `good`: news, not an error. */
export interface FindError {
  title: string;
  body: string;
  tone?: "good";
}

/** "482 1" while typing; the stored value is digits only. */
const display = (digits: string) =>
  digits.length > 3 ? `${digits.slice(0, 3)} ${digits.slice(3)}` : digits;

export const maskedId = (id: string | null) => (id ? `ID ••••${id.slice(-4)}` : "No student ID");

/**
 * C1 · PIN entry. Type the 5 digits and press Enter. F2 takes a walk-up order
 * (C4); F3 finds by name; F6 opens the history of paid orders (C6).
 * Errors (C5) appear under the field, which keeps the PIN for retyping.
 */
export function C1Find({
  onFound,
  onWalkup,
  onHistory,
  error: initialError,
}: {
  onFound(order: CounterOrder): void;
  onWalkup(): void;
  onHistory(): void;
  error?: FindError | null;
}) {
  const [digits, setDigits] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<FindError | null>(initialError ?? null);
  const [searching, setSearching] = useState(false);
  const typedAt = useRef<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useKeys((e) => {
    if (e.key === "F3") {
      e.preventDefault();
      setSearching((s) => !s);
    } else if (e.key === "F2") {
      e.preventDefault();
      onWalkup();
    } else if (e.key === "F6") {
      e.preventDefault();
      onHistory();
    } else if (e.key === "Escape" && error && !searching) {
      // Esc, like ×, puts the message away and leaves the PIN field ready.
      e.preventDefault();
      dismiss();
    }
  });

  function dismiss() {
    setError(null);
    input.current?.focus();
  }

  async function find(pin: string, typed: string | null) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const q = typed ? `?typedAt=${encodeURIComponent(typed)}` : "";
      const r = await api<{ order: CounterOrder }>(`/counter/orders/by-pin/${pin}${q}`);
      onFound(r.order);
    } catch (e) {
      setBusy(false);
      setError(findError(e, pin));
      input.current?.select();
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (digits.length === 5) void find(digits, typedAt.current);
  }

  return (
    <main className="screen-desk">
      <StaffBar title="Counter">
        <CouponOutputSwitch />
      </StaffBar>

      <form onSubmit={submit} className="flex flex-col gap-3">
        <label htmlFor="pin" className="text-body font-semibold">
          Enter the student's order PIN
        </label>
        <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:gap-4">
          <input
            id="pin"
            ref={input}
            autoFocus
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
            value={display(digits)}
            onChange={(e) => {
              const next = e.target.value.replace(/\D/g, "").slice(0, 5);
              if (next && !digits) typedAt.current = new Date().toISOString();
              if (!next) typedAt.current = null;
              setDigits(next);
              if (error) setError(null);
            }}
            aria-invalid={!!error}
            aria-describedby={error ? "find-error" : "pin-help"}
            className={`h-20 w-full rounded-card sm:h-[116px] sm:w-[460px] border-2 bg-surface px-6 text-center font-display text-pin font-bold tracking-[0.15em]
              focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-info
              ${error ? "border-warn" : "border-line-strong"}`}
          />
          <Button type="submit" disabled={digits.length !== 5 || busy}>
            Find order ↵
          </Button>
        </div>
        <p id="pin-help" className="text-caption text-muted">
          Type the 5 digits shown on the student's phone and press Enter.
        </p>
      </form>

      {error && (
        <div
          id="find-error"
          role={error.tone === "good" ? "status" : "alert"}
          className={`flex items-start gap-3 rounded-card border-[1.5px] p-4 ${
            error.tone === "good" ? "border-good bg-good-tint" : "border-warn bg-warn-tint"
          }`}
        >
          <div className="flex-1">
            <p
              className={`text-bar font-bold ${error.tone === "good" ? "text-good" : "text-warn"}`}
            >
              {error.title}
            </p>
            <p className="text-body">{error.body}</p>
          </div>
          <CloseButton label="Dismiss message (Esc)" onClick={dismiss} className="-my-2 -mr-2" />
        </div>
      )}

      {searching && (
        <NameSearch
          onPick={(r) => {
            setSearching(false);
            setDigits(r.pin);
            void find(r.pin, null);
          }}
          onClose={() => {
            setSearching(false);
            input.current?.focus();
          }}
        />
      )}

      <div className="flex-1" />
      <div className="grid grid-cols-1 gap-3 sm:flex">
        <Button variant="secondary" onClick={onWalkup}>
          Walk-up order (F2)
        </Button>
        <Button variant="secondary" onClick={() => setSearching((s) => !s)}>
          Find by name (F3)
        </Button>
        <Button variant="secondary" onClick={onHistory}>
          History (F6)
        </Button>
      </div>
    </main>
  );
}

function findError(e: unknown, pin: string): FindError {
  const shown = formatPin(pin);
  if (e instanceof ApiError) {
    switch (e.code) {
      case "not_found":
        return {
          title: `No active order with PIN ${shown}`,
          body: "Check the number on the student's phone and type it again. Nothing has been charged. Or press F3 to find by name.",
        };
      case "expired":
        return {
          title: `Order expired at ${clock(String(e.body.expiredAt))}`,
          body: "The food was released and nothing was charged. The student can order again.",
        };
      case "already_paid":
        return {
          title: `PIN ${shown} was already paid at ${clock(String(e.body.paidAt))}`,
          body: "Nothing more has been charged. The student should already have a coupon.",
        };
      case "refunded":
        return {
          title: `PIN ${shown} was refunded at ${clock(String(e.body.refundedAt))}`,
          body: "The order was cancelled and the money given back. The student can order again.",
        };
      case "invalid_request":
        return { title: "A PIN is 5 digits", body: "Type all 5 digits and press Enter." };
    }
    if (e.status === 401) return { title: "Signed out", body: "Log in again to keep serving." };
  }
  return {
    title: "Couldn't reach the server",
    body: "Check the connection and press Enter to try again. Nothing has been charged.",
  };
}

/** F3 · Find by name: today's open orders whose name or student ID matches. */
function NameSearch({ onPick, onClose }: { onPick(r: SearchResult): void; onClose(): void }) {
  const [text, setText] = useState("");
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [failed, setFailed] = useState(false);

  async function search(e: FormEvent) {
    e.preventDefault();
    if (text.trim().length < 2) return;
    setFailed(false);
    try {
      const r = await api<{ results: SearchResult[] }>(
        `/counter/orders/search?name=${encodeURIComponent(text.trim())}`,
      );
      setResults(r.results);
    } catch {
      setFailed(true);
    }
  }

  return (
    <section className="card flex flex-col gap-3" aria-label="Find by name">
      <form onSubmit={search} className="flex flex-wrap items-center gap-3">
        <label htmlFor="name-search" className="basis-full text-body font-semibold sm:basis-auto">
          Student name or ID
        </label>
        <input
          id="name-search"
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && onClose()}
          className="h-11 min-w-0 flex-1 basis-full rounded-button border-[1.5px] border-line-strong px-3 text-[16px] focus-visible:outline-2 focus-visible:outline-info sm:basis-auto"
        />
        <Button type="submit" disabled={text.trim().length < 2}>
          Search ↵
        </Button>
        <Button type="button" variant="secondary" onClick={onClose}>
          Close (Esc)
        </Button>
      </form>
      {failed && (
        <p role="alert" className="text-body text-warn">
          Couldn't search. Try again.
        </p>
      )}
      {results?.length === 0 && <p className="text-muted">No open order matches.</p>}
      {results && results.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label="Matching orders">
          {results.map((r) => (
            <li key={r.id}>
              <button
                onClick={() => onPick(r)}
                className="flex w-full min-h-11 flex-wrap items-center justify-between gap-x-3 rounded-button border-[1.5px] border-line px-4 py-2 text-left hover:bg-app focus-visible:outline-2 focus-visible:outline-info"
              >
                <span className="font-semibold">
                  {r.name} · {maskedId(r.studentId)}
                </span>
                <span className="text-muted">
                  #{r.ticket} · PIN {formatPin(r.pin)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Printer or PDF for the coupon. C3 downloads the coupon
 * instead of opening the print dialog. Remembered on this machine.
 */
function CouponOutputSwitch() {
  const [output, setOutput] = useState<CouponOutput>(couponOutput);
  const choose = (o: CouponOutput) => {
    setCouponOutput(o);
    setOutput(o);
    document.getElementById("pin")?.focus(); // back to typing PINs
  };
  return (
    <div role="group" aria-label="Coupon output" className="flex items-center gap-2">
      <span className="text-caption text-muted">Coupon:</span>
      {(["printer", "pdf"] as const).map((o) => (
        <button
          key={o}
          type="button"
          aria-pressed={output === o}
          onClick={() => choose(o)}
          className={`min-h-11 rounded-button border-[1.5px] px-3 text-caption lg:min-h-9 font-bold focus-visible:outline-2 focus-visible:outline-info ${
            output === o ? "border-good bg-good-tint text-good" : "border-line-strong bg-surface"
          }`}
        >
          {o === "printer" ? "Printer" : "PDF"}
        </button>
      ))}
    </div>
  );
}
