/** "13:03" in Accra time. Times are stored in UTC. */
export function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Accra",
  });
}

/** Whole minutes from now until `iso`, never below 0. */
export function minutesUntil(iso: string, now = Date.now()): number {
  return Math.max(0, Math.round((Date.parse(iso) - now) / 60_000));
}
