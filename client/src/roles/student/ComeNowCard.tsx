import { formatPin } from "@hungerbytes/core";
import { useEffect, useState } from "react";
import { pushState, turnOnPush, type PushState } from "../../lib/push";
import { Button, CloseButton } from "../../ui";

/** sessionStorage: the id of the order just placed, so S5 asks to turn the alert on. */
export const ASK_ALERT_KEY = "hb-ask-alert";

const KEEP_OPEN =
  "Or keep this page open: we'll show a full-screen alert here when it's your turn.";

export interface ComeNowAlert {
  /** null while we find out how alerts stand on this browser. */
  state: PushState | null;
  busy: boolean;
  failed: boolean;
  /** The iPhone "Add to Home Screen" steps are open. */
  guide: boolean;
  closeGuide(): void;
  /** Call from a tap: browsers only ask for permission then. */
  turnOn(): Promise<PushState | null>;
}

/** How the come-now alert stands on this browser, shared by the S5 card and sheet. */
export function useComeNowAlert(): ComeNowAlert {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [guide, setGuide] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    pushState()
      .then((s) => live && setState(s))
      .catch(() => live && setState("unsupported"));
    return () => {
      live = false;
    };
  }, []);

  async function turnOn(): Promise<PushState | null> {
    if (state === "ios-install") {
      setGuide(true);
      return state;
    }
    setBusy(true);
    setFailed(false);
    try {
      const next = await turnOnPush();
      setState(next);
      return next;
    } catch {
      setFailed(true);
      return null;
    } finally {
      setBusy(false);
    }
  }

  return { state, busy, failed, guide, closeGuide: () => setGuide(false), turnOn };
}

/**
 * On S5 while waiting: "Get a come-now alert". Permission is asked only after
 * this tap. On an iPhone in Safari, it first shows how to add the app to the
 * Home Screen, which iPhones need before they allow alerts.
 */
export function ComeNowCard({ alert }: { alert: ComeNowAlert }) {
  const { state, busy, failed, guide, closeGuide, turnOn } = alert;
  if (state === null) return null;

  return (
    <section className="card flex flex-col gap-2" aria-label="Come-now alert" aria-live="polite">
      {state === "on" ? (
        <>
          <p className="text-body font-semibold text-good">✓ Come-now alert is on</p>
          <p className="text-caption text-muted">
            We'll alert this phone when it's your turn, even with the app closed. Go and study.
          </p>
        </>
      ) : state === "denied" ? (
        <>
          <p className="text-body font-semibold">Alerts are blocked for HungerBytes</p>
          <p className="text-caption text-muted">
            Allow notifications for this site in your browser's settings. {KEEP_OPEN}
          </p>
        </>
      ) : state === "unsupported" ? (
        <p className="text-caption text-muted">
          This browser can't send alerts. {KEEP_OPEN.replace("Or keep", "Keep")}
        </p>
      ) : (
        <>
          <p className="text-body font-semibold">Leave the line, not your lunch</p>
          <p className="text-caption text-muted">
            We'll alert you when it's your turn, so you don't have to watch the screen.
          </p>
          <Button full onClick={() => void turnOn()} disabled={busy} aria-busy={busy}>
            {busy ? "Turning on…" : "Get a come-now alert"}
          </Button>
          {failed && (
            <p role="alert" className="text-caption text-warn">
              That didn't work. Try again. {KEEP_OPEN}
            </p>
          )}
        </>
      )}
      {guide && <AddToHomeScreen onClose={closeGuide} />}
    </section>
  );
}

/**
 * Just after "Confirm order": a sheet asking to turn the alert on, so the
 * student can close the app and still hear when it's their turn. Shown only
 * while the alert can still be turned on (not on, blocked or unsupported).
 * "Not now", ×, Esc and a tap outside close it; the S5 card stays below.
 */
export function TurnOnAlertSheet({
  pin,
  alert,
  onClose,
}: {
  pin: string;
  alert: ComeNowAlert;
  onClose(): void;
}) {
  const { busy, failed, turnOn } = alert;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  async function tap() {
    const next = await turnOn();
    // Done, or the iPhone steps are up, or the card below now explains why not.
    if (next !== null) onClose();
  }

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-ink/50"
      onClick={() => !busy && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="alert-sheet-title"
        aria-describedby="alert-sheet-body"
        onClick={(e) => e.stopPropagation()}
        className="flex w-full max-w-[430px] flex-col gap-3 rounded-t-[20px] bg-surface p-5 pb-8 motion-safe:animate-[sheet-up_200ms_ease-out]"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-caption font-semibold text-good">
              Order placed · PIN {formatPin(pin)}
            </p>
            <h2 id="alert-sheet-title" className="font-display text-screen font-bold">
              Get told when it's your turn
            </h2>
          </div>
          <CloseButton
            label="Close, not now"
            onClick={onClose}
            disabled={busy}
            className="-mt-2 -mr-2"
          />
        </div>
        <p id="alert-sheet-body" className="text-body text-muted">
          We'll buzz this phone when it's your turn, so you can close the app and go study.
        </p>
        {failed && (
          <p role="alert" className="text-body font-semibold text-warn">
            That didn't work. Try again, or keep the app open.
          </p>
        )}
        <Button full autoFocus onClick={() => void tap()} disabled={busy} aria-busy={busy}>
          {busy ? "Turning on…" : "Turn on alerts"}
        </Button>
        <Button variant="secondary" full onClick={onClose} disabled={busy}>
          Not now
        </Button>
      </div>
    </div>
  );
}

/** iPhone: alerts need the app on the Home Screen. Three steps, then tap the button again. */
function AddToHomeScreen({ onClose }: { onClose(): void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-ink/50" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="a2hs-title"
        onClick={(e) => e.stopPropagation()}
        className="flex w-full max-w-[430px] flex-col gap-4 rounded-t-[20px] bg-surface p-5 pb-8 motion-safe:animate-[sheet-up_200ms_ease-out]"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id="a2hs-title" className="font-display text-screen font-bold">
            Add HungerBytes to your Home Screen
          </h2>
          <CloseButton onClick={onClose} className="-mt-2 -mr-2" />
        </div>
        <p className="text-body text-muted">
          iPhones only send alerts from apps on the Home Screen. It takes ten seconds:
        </p>
        <ol className="flex flex-col gap-3">
          {[
            <>
              Tap <ShareIcon /> <strong>Share</strong> at the bottom of Safari.
            </>,
            <>
              Choose <strong>Add to Home Screen</strong>, then <strong>Add</strong>.
            </>,
            <>
              Open <strong>HungerBytes</strong> from your Home Screen and tap{" "}
              <strong>Get a come-now alert</strong> again.
            </>,
          ].map((step, i) => (
            <li key={i} className="flex items-start gap-3">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-ink text-caption font-bold text-on-dark">
                {i + 1}
              </span>
              <span className="pt-0.5 text-body">{step}</span>
            </li>
          ))}
        </ol>
        <p className="text-caption text-muted">{KEEP_OPEN}</p>
        <Button full autoFocus onClick={onClose}>
          Got it
        </Button>
      </div>
    </div>
  );
}

function ShareIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="inline size-5 align-text-bottom text-info"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-label="Share icon"
    >
      <path d="M12 3v12M8 7l4-4 4 4" />
      <path d="M6 11H5v10h14V11h-1" />
    </svg>
  );
}
