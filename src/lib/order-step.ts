/**
 * True when `amount` is a whole multiple of `step` (no step = always on step).
 * Float-safe to 1e-9. Local test only (Arta open-items plan B7).
 */
export function isOnStep(amount: number, step: number | null): boolean {
  if (step === null || !(step > 0)) return true;
  const ratio = amount / step;
  return Math.abs(ratio - Math.round(ratio)) < 1e-9;
}
