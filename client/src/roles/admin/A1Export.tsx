import { useState } from "react";

/** Today in Accra, "YYYY-MM-DD" (en-CA formats dates that way). */
const accraToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Accra" });

/**
 * A1 · Export the timing log as CSV for any day: one row per order with when
 * it was confirmed, called, found, charged and printed, and the seconds at the
 * counter. For measuring the counter against the ~5 s estimate.
 */
export function A1Export() {
  const [date, setDate] = useState(accraToday);
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date);

  return (
    <section aria-labelledby="a1-export" className="card flex flex-col gap-3">
      <h2 id="a1-export" className="font-display text-bar font-bold">
        Timing log
      </h2>
      <p className="text-caption text-muted">
        One row per order: confirmed, called, found, charged, printed, and seconds at the counter.
        Opens in Excel or Google Sheets.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-body font-semibold">Day</span>
          <input
            type="date"
            value={date}
            max={accraToday()}
            onChange={(e) => setDate(e.target.value)}
            className="h-11 rounded-button border-[1.5px] border-line-strong bg-surface px-3 text-body focus-visible:outline-2 focus-visible:outline-info"
          />
        </label>
        <a
          href={valid ? `/api/admin/timing-log.csv?date=${date}` : undefined}
          aria-disabled={!valid}
          download
          className={`inline-flex min-h-11 items-center rounded-button bg-ink px-4 py-3 text-body font-bold text-on-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-info ${
            valid ? "" : "pointer-events-none opacity-40"
          }`}
        >
          Export timing log (CSV)
        </a>
      </div>
    </section>
  );
}
