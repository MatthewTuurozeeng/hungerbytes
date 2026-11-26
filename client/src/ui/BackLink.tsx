import { Link } from "react-router";

/** The Back arrow at the top left of S3–S7 (fix 1). 44 px tap target. */
export function BackLink({ to }: { to: string }) {
  return (
    <Link
      to={to}
      aria-label="Back"
      className="-ml-2 inline-flex size-11 shrink-0 items-center justify-center rounded-button text-screen focus-visible:outline-2 focus-visible:outline-info"
    >
      ←
    </Link>
  );
}
