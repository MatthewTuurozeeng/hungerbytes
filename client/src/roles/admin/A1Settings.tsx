import { SettingsBody, type Settings } from "@hungerbytes/core";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { api } from "../../lib/api";
import { Button } from "../../ui";

type Field = keyof Settings;
type Draft = Record<Field, string>;

/** Allowed range for each setting, as the server checks it, for the error message. */
const RANGE: Record<Field, string> = {
  queueTriggerMinutes: "0 to 60 minutes",
  callAtPeopleLeft: "1 to 50 people",
  holdMinutes: "5 to 240 minutes",
  holdAfterCallMinutes: "1 to 120 minutes",
  defaultServiceSeconds: "5 to 600 seconds",
};
const NAME: Record<Field, string> = {
  queueTriggerMinutes: "The queue start",
  callAtPeopleLeft: '"Come now"',
  holdMinutes: "The hold after ordering",
  holdAfterCallMinutes: "The hold after the alert",
  defaultServiceSeconds: "Time per student",
};

const toDraft = (s: Settings) =>
  Object.fromEntries(Object.entries(s).map(([k, v]) => [k, String(v)])) as Draft;

/**
 * A1 · Queue and expiry settings (fix 14). Each number is a field inside its
 * sentence. Saved through Hallmark, they apply at once: e.g. a bigger "come
 * now" number calls those students straight away.
 */
export function A1Settings() {
  const [saved, setSaved] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ settings: Settings }>("/admin/settings")
      .then((r) => {
        setSaved(r.settings);
        setDraft(toDraft(r.settings));
      })
      .catch(() => setError("Couldn't load the settings. Reload the page to try again."));
  }, []);

  const changed =
    !!saved &&
    !!draft &&
    (Object.keys(saved) as Field[]).some((k) => String(saved[k]) !== draft[k]);

  function set(field: Field, value: string) {
    setDraft((d) => d && { ...d, [field]: value.replace(/\D/g, "") });
    setDone(false);
    setError(null);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const parsed = SettingsBody.safeParse(
      Object.fromEntries(
        Object.entries(draft).map(([k, v]) => [k, v.trim() === "" ? NaN : Number(v)]),
      ),
    );
    if (!parsed.success) {
      const field = parsed.error.issues[0]!.path[0] as Field;
      return setError(`${NAME[field]} must be ${RANGE[field]}.`);
    }
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ settings: Settings }>("/admin/settings", {
        method: "PUT",
        body: JSON.stringify(parsed.data),
      });
      setSaved(r.settings);
      setDraft(toDraft(r.settings));
      setDone(true);
    } catch {
      setError("The settings didn't save. Check the connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const num = (field: Field, label: string) =>
    draft && (
      <input
        inputMode="numeric"
        aria-label={label}
        value={draft[field]}
        onChange={(e) => set(field, e.target.value)}
        className="mx-1 inline-block h-10 w-16 rounded-button border-[1.5px] border-line-strong bg-surface text-center text-body font-bold focus-visible:outline-2 focus-visible:outline-info"
      />
    );

  return (
    <section aria-labelledby="a1-settings" className="card flex flex-col gap-4">
      <h2 id="a1-settings" className="font-display text-bar font-bold">
        Queue and expiry
      </h2>
      {!draft && !error && <p className="text-muted">Loading…</p>}
      {draft && (
        <form onSubmit={save} noValidate className="flex flex-col gap-3">
          <Row>
            Start the virtual queue when the wait is over{" "}
            {num("queueTriggerMinutes", "Start the virtual queue when the wait is over, minutes")}{" "}
            min
          </Row>
          <Row>
            Send "come now" at {num("callAtPeopleLeft", 'Send "come now" at, people left')} people
            left
          </Row>
          <Row>
            Release unpaid orders after {num("holdMinutes", "Release unpaid orders after, minutes")}{" "}
            min, or {num("holdAfterCallMinutes", "Or this many minutes after the come-now alert")}{" "}
            min after the alert, whichever comes first
          </Row>
          <Row>
            Until the counter has been timed today, allow{" "}
            {num("defaultServiceSeconds", "Seconds per student until timed")} seconds per student
          </Row>

          {error && (
            <p role="alert" className="text-body font-semibold text-warn">
              {error}
            </p>
          )}
          {done && !changed && (
            <p role="status" className="text-body font-semibold text-good">
              Saved. The new settings are in force now.
            </p>
          )}
          <div className="flex gap-3">
            <Button type="submit" disabled={!changed || busy} aria-busy={busy}>
              {busy ? "Saving…" : "Save settings"}
            </Button>
            {changed && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setDraft(toDraft(saved!));
                  setError(null);
                }}
              >
                Undo changes
              </Button>
            )}
          </div>
        </form>
      )}
      {!draft && error && (
        <p role="alert" className="text-body font-semibold text-warn">
          {error}
        </p>
      )}
    </section>
  );
}

function Row({ children }: { children: ReactNode }) {
  return <p className="text-body leading-[2.75rem]">{children}</p>;
}
