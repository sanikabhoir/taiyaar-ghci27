/**
 * Money helpers. Internally every amount is an integer number of PAISE; we convert
 * from rupees once on input and round to whole rupees only for display.
 */
export type Paise = number;

export const toPaise = (rupees: number): Paise => Math.round(rupees * 100);
/** Whole rupees for display (rounded half away from zero). */
export const toRupees = (p: Paise): number => (p < 0 ? -Math.round(-p / 100) : Math.round(p / 100));
/** Apply a rate to an amount; result is integer paise. */
export const applyRate = (p: Paise, rate: number): Paise => Math.round(p * rate);
export const sumPaise = (xs: Paise[]): Paise => xs.reduce((a, b) => a + b, 0);
export const round1 = (x: number): number => Math.round(x * 10) / 10;
export const round2 = (x: number): number => Math.round(x * 100) / 100;

/** Indian digit grouping: 1234567 -> "12,34,567". */
export function groupIndian(n: number): string {
  const neg = n < 0;
  const s = Math.abs(Math.round(n)).toString();
  if (s.length <= 3) return (neg ? "-" : "") + s;
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return (neg ? "-" : "") + rest + "," + last3;
}

/** "₹1,23,456" from paise. */
export const formatInr = (p: Paise): string => `₹${groupIndian(toRupees(p))}`;
