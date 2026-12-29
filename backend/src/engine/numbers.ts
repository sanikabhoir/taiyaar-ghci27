/**
 * Collects every number in an engine JSON object, in the units a human-facing text would use:
 * paise fields (key ending in "P") become whole rupees; fractions (rates) also appear as percents.
 * This is the "allowed set" for the LLM number validator.
 */
import { toRupees } from "./money.js";

export function engineNumbers(obj: unknown): number[] {
  const out = new Set<number>();
  const add = (n: number, key: string) => {
    if (!Number.isFinite(n)) return;
    if (key.endsWith("P")) {
      out.add(toRupees(n));
      return;
    }
    out.add(n);
    if (Math.abs(n) > 0 && Math.abs(n) < 1) out.add(Math.round(n * 10000) / 100); // 0.25 -> 25 (%)
  };
  const walk = (v: unknown, key: string) => {
    if (typeof v === "number") add(v, key);
    else if (Array.isArray(v)) v.forEach((x) => walk(x, key));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, k);
  };
  walk(obj, "");
  return [...out];
}
