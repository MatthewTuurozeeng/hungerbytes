import { TOP_UP_LABEL, formatGhs, type TopUpMethod } from "@hungerbytes/core";

/**
 * S4 and S6, when the order costs more than the Meal Plan balance: the Meal
 * Plan pays what it can, and the student says how they'll pay the rest at the
 * counter, cash or MoMo. Nothing is taken in the app; the counter starts on
 * this choice and the coupon and records show the split. Confirm waits for a
 * choice, so nobody is surprised at the till.
 */
export function TopUpChoice({
  mealPlanPesewas,
  topUpPesewas,
  method,
  onMethod,
}: {
  mealPlanPesewas: number;
  topUpPesewas: number;
  method: TopUpMethod | null;
  onMethod(m: TopUpMethod): void;
}) {
  return (
    <section
      className="card flex flex-col gap-3"
      aria-labelledby="top-up-title"
      aria-describedby="top-up-body"
    >
      <div>
        <h2 id="top-up-title" className="text-body font-semibold">
          Pay the rest at the counter
        </h2>
        <p id="top-up-body" className="text-caption text-muted">
          Your Meal Plan pays {formatGhs(mealPlanPesewas)}. You pay {formatGhs(topUpPesewas)} at the
          counter. How?
        </p>
      </div>
      <div role="radiogroup" aria-labelledby="top-up-title" className="grid grid-cols-2 gap-2">
        {(["cash", "momo"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={method === m}
            onClick={() => onMethod(m)}
            className={`min-h-11 rounded-button border-[1.5px] px-3 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-info ${
              method === m ? "border-ink bg-ink text-on-dark" : "border-line-strong bg-surface"
            }`}
          >
            {method === m ? "✓ " : ""}
            {TOP_UP_LABEL[m]}
          </button>
        ))}
      </div>
    </section>
  );
}

/** The balance card's rows for a split: Meal Plan, then cash or MoMo. */
export function SplitRows({
  mealPlanPesewas,
  topUpPesewas,
  method,
}: {
  mealPlanPesewas: number;
  topUpPesewas: number;
  method: TopUpMethod | null;
}) {
  return (
    <>
      <div className="flex justify-between">
        <span>Meal Plan pays</span>
        <span>{formatGhs(mealPlanPesewas)}</span>
      </div>
      <div className="flex justify-between font-semibold">
        <span>
          {method ? `${TOP_UP_LABEL[method]} at the counter` : "Cash or MoMo at the counter"}
        </span>
        <span>{formatGhs(topUpPesewas)}</span>
      </div>
    </>
  );
}
