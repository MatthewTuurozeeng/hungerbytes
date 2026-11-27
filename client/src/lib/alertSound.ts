/**
 * The "come now" sound and buzz for the open app (F10 fallback). Browsers only
 * play sound after the person has tapped the page once, so the audio is set up
 * on the first tap and used later.
 */
let ctx: AudioContext | null = null;

export function primeAlertSound(): void {
  if (ctx || typeof AudioContext === "undefined") return;
  try {
    ctx = new AudioContext();
  } catch {
    ctx = null;
  }
}

/** Three rising beeps and a vibration. Quietly does nothing where not allowed. */
export function playComeNow(): void {
  navigator.vibrate?.([200, 100, 200, 100, 400]);
  if (!ctx) return;
  void ctx.resume().catch(() => undefined);
  const start = ctx.currentTime + 0.05;
  [660, 880, 1100].forEach((freq, i) => {
    const osc = ctx!.createOscillator();
    const gain = ctx!.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    const t = start + i * 0.22;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.3, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    osc.connect(gain).connect(ctx!.destination);
    osc.start(t);
    osc.stop(t + 0.2);
  });
}
