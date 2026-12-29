/**
 * Rule-based rating of one rehearsal answer (no LLM): clear / needs_detail / risky, with exactly one tip.
 *  - risky: a risky phrase, or an amount that contradicts her file (no stated amount within 10%)
 *  - clear: every expected figure stated (within 10%), an expected keyword present, enough words
 *  - needs_detail: anything else
 */
import { groupIndian } from "../engine/money.js";
import { extractNumbers } from "../lib/hindiNumbers.js";
import type { KeyFacts } from "../outputs/facts.js";
import type { FactKey, RehearsalQuestion } from "./questions.js";

export type Rating = "clear" | "needs_detail" | "risky";
export interface AnswerRating {
  rating: Rating;
  tip: { hi: string; en: string };
  matched: FactKey[];
  contradicted: FactKey[];
  riskyPhrase: string | null;
}

export const NUMBER_TOLERANCE = 0.1;
const norm = (s: string) => ` ${s.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ").replace(/\s+/g, " ")} `;
const has = (text: string, phrase: string) => text.includes(` ${norm(phrase).trim()} `);

export function factValue(f: KeyFacts, k: FactKey): number | null {
  return f[k] ?? null;
}

export function fillTip(tip: string, f: KeyFacts): string {
  return tip.replace(/\{(\w+)\}/g, (_m, k: string) => {
    const v = (f as unknown as Record<string, unknown>)[k];
    return typeof v === "number" ? (v >= 1000 ? groupIndian(v) : String(v)) : "";
  });
}

export function rateAnswer(q: RehearsalQuestion, answer: string, f: KeyFacts): AnswerRating {
  const text = norm(answer);
  const words = answer.split(/\s+/).filter(Boolean).length;
  const nums = extractNumbers(answer).map((n) => n.value);
  const matched: FactKey[] = [];
  const contradicted: FactKey[] = [];
  for (const k of q.expect_numbers ?? []) {
    const target = factValue(f, k);
    if (target === null || target === 0) continue;
    const close = nums.some((n) => Math.abs(n - target) / target <= NUMBER_TOLERANCE);
    if (close) matched.push(k);
    else if (nums.some((n) => (target >= 1000 ? n >= 1000 : n > 0))) contradicted.push(k);
  }
  const riskyPhrase = (q.risky_any ?? []).find((p) => has(text, p)) ?? null;
  const keywordOk = !q.expect_any?.length || q.expect_any.some((p) => has(text, p));
  const numbersOk = matched.length === (q.expect_numbers ?? []).filter((k) => (factValue(f, k) ?? 0) !== 0).length;

  let rating: Rating;
  if (riskyPhrase || contradicted.length) rating = "risky";
  else if (numbersOk && keywordOk && words >= q.min_words) rating = "clear";
  else rating = "needs_detail";
  const key = rating === "clear" ? "clear" : rating === "risky" ? "risky" : "detail";
  const tip = { hi: fillTip(q[`tip_${key}_hi`], f), en: fillTip(q[`tip_${key}_en`], f) };
  return { rating, tip, matched, contradicted, riskyPhrase };
}
