/**
 * Rule 1: the LLM never outputs a number the finance engine did not produce.
 * Extracts every number from LLM text (digits, Indian grouping, Devanagari digits, "1.5 lakh",
 * "dedh lakh"...) and checks each against the allowed set from the engine JSON.
 * A number is allowed when it equals an allowed value or a plain rounding of one
 * (whole number, 1-2 decimals, up/down to whole units, nearest 100 / 1,000 / 10,000 / 0.1 lakh),
 * or is a small integer (week numbers, list indices).
 */
import { extractNumbers } from "../lib/hindiNumbers.js";

export interface ValidatorOptions {
  /** Integers 0..smallIntMax are always allowed (default 12: list indices, months, weeks). */
  smallIntMax?: number;
}

export interface ValidationResult {
  ok: boolean;
  found: number[];
  offending: number[];
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

function roundings(a: number): number[] {
  const r = [a, Math.round(a), Math.floor(a), Math.ceil(a), Math.round(a * 10) / 10, Math.round(a * 100) / 100];
  if (Math.abs(a) >= 1000) {
    for (const step of [100, 1000, 10000, 100000]) r.push(Math.round(a / step) * step, Math.floor(a / step) * step);
  }
  return r;
}

export function buildAllowedSet(values: number[]): number[] {
  const out = new Set<number>();
  // losses and shortfalls are negative in the engine but are written without a sign ("Rs 5,000 ka ghaata")
  for (const v of values) if (Number.isFinite(v)) for (const r of [...roundings(v), ...roundings(Math.abs(v))]) out.add(r);
  return [...out];
}

export function numbersIn(text: string): number[] {
  return extractNumbers(text, { strict: true }).map((s) => s.value);
}

export function validateNumbers(text: string, allowedValues: number[], opts: ValidatorOptions = {}): ValidationResult {
  const smallIntMax = opts.smallIntMax ?? 12;
  const allowed = buildAllowedSet(allowedValues);
  const found = numbersIn(text);
  const offending = found.filter((x) => {
    if (Number.isInteger(x) && x >= 0 && x <= smallIntMax) return false;
    return !allowed.some((a) => near(a, x));
  });
  return { ok: offending.length === 0, found, offending };
}
