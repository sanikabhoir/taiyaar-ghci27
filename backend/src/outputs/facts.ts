/**
 * The numbers every output (PDF, brief, Hindi summary, verdict explanation) may use, taken from the
 * engine result and rounded for display only. Nothing here calculates anything new.
 */
import { unitWords } from "../config/data.js";
import { getConfig } from "../config/schemes.js";
import type { ProjectFileDoc } from "../db/repositories.js";
import { round2, toRupees } from "../engine/money.js";
import { engineNumbers } from "../engine/numbers.js";
import type { Evaluation } from "../engine/types.js";
import { numbersIn } from "../llm/numberValidator.js";

export const SCHEME_LABEL = { pmegp: "PMEGP", mudra: "Mudra" } as const;
export const SCHEME_LABEL_HI = { pmegp: "PMEGP", mudra: "मुद्रा" } as const;
export const BUSINESS_LABEL = {
  tailoring: { en: "Tailoring unit", hi: "सिलाई का काम" },
  snacks: { en: "Snack-making unit", hi: "नमकीन और पापड़ का काम" },
  beauty_parlour: { en: "Beauty parlour", hi: "ब्यूटी पार्लर" },
} as const;

/** The plan she is going ahead with: the suggested smaller loan if she chose it, else the full plan. */
export function chosenEvaluation(file: ProjectFileDoc): Evaluation {
  return file.plan === "suggested" && file.result.suggested ? file.result.suggested : file.result.full;
}

export function keyFacts(file: ProjectFileDoc) {
  const ev = chosenEvaluation(file);
  const p = ev.plan;
  const r = file.result;
  return {
    name: file.profile.name,
    scheme: SCHEME_LABEL[file.input.scheme],
    schemeHi: SCHEME_LABEL_HI[file.input.scheme],
    business: BUSINESS_LABEL[file.input.businessType],
    /** Unit nouns, singular and plural, in both languages. */
    units: unitWords(file.input.businessType),
    verdict: r.verdict,
    planChoice: file.plan,
    mudraCategory: p.mudraCategory,
    projectCost: toRupees(p.means.projectCostP),
    capex: toRupees(p.capexP),
    workingCapital: toRupees(p.workingCapitalP),
    /** Working capital as a share of the project cost; "high" = worth checking with the bank (limit in config). */
    workingCapitalPct: p.means.projectCostP > 0 ? Math.round((p.workingCapitalP / p.means.projectCostP) * 100) : 0,
    workingCapitalHigh: p.workingCapitalLimit ? p.workingCapitalLimit.overP > 0 : p.workingCapitalP > p.means.projectCostP * getConfig().v<number>("operations_defaults.working_capital_review_share"),
    /** PMEGP's own limit (percent of the project cost) and the rupees above it; null for Mudra, which has no such rule. */
    workingCapitalMaxPct: p.workingCapitalLimit ? Math.round(p.workingCapitalLimit.maxShare * 100) : null,
    workingCapitalOver: toRupees(p.workingCapitalLimit?.overP ?? 0),
    ownContribution: toRupees(p.means.ownContributionP),
    subsidy: toRupees(p.means.subsidyP),
    /** What the bank lends (project cost minus her share). EMI and DSCR are on this. */
    loan: toRupees(p.means.loanP),
    /** Information only: the loan after the bank adjusts the subsidy against it, after the lock-in. */
    effectiveLoan: toRupees(p.means.effectiveLoanAfterSubsidyP),
    subsidyLockInYears: p.means.subsidyLockInYears,
    fullLoan: toRupees(r.full.plan.means.loanP),
    emi: toRupees(p.emiP),
    tenureMonths: p.tenureMonths,
    moratoriumMonths: p.moratoriumMonths,
    interestPct: round2(p.interestRatePa * 100),
    unitsPerDay: p.unitsPerDay,
    /** Real values (one decimal): sales a day to cover costs, and to cover costs plus the full instalment. */
    breakEvenUnitsPerDay: p.breakEvenUnitsPerDay,
    unitsForCostsAndEmiPerDay: p.unitsForCostsAndEmiPerDay,
    /** Whole units a day she needs (costs plus instalment, rounded up). */
    unitsNeededPerDay: p.unitsNeededPerDay,
    moratoriumPayment: toRupees(p.moratoriumPaymentP),
    monthlySurplus: toRupees(p.operatingProfitMonthlyP),
    /** Plain answer to "can she pay the instalment?": what she keeps vs the instalment (bank's average norm). */
    instalmentComfort: (p.operatingProfitMonthlyP < p.emiP ? "short" : p.operatingProfitMonthlyP >= p.emiP * getConfig().v<number>("verdict_thresholds.avg_dscr") ? "comfortable" : "tight") as "short" | "comfortable" | "tight",
    dscrMin: p.dscrMin === null ? null : round2(p.dscrMin),
    dscrAvg: p.dscrAvg === null ? null : round2(p.dscrAvg),
    salesDropPct: Math.round(ev.stressSales.salesDrop * 100),
    stressCoversEmi: ev.stressSales.coversEmi,
    stressShortfall: toRupees(ev.stressSales.monthlyShortfallP),
    delayMonths: ev.stressDelay.delayMonths,
    delayCanPay: ev.stressDelay.canPay,
    delayInterestOnly: ev.stressDelay.interestOnly,
    delayDue: toRupees(ev.stressDelay.totalDueP),
    /** Of the working capital: kept for the first month's raw material, and what is left for a late start. */
    delayKeptForMaterial: toRupees(ev.stressDelay.keptForMaterialP),
    delayBuffer: toRupees(ev.stressDelay.bufferP),
    /** "Ready, with one risk": stress results that do not stop the loan but must be said with the verdict. */
    risks: ev.risks ?? [],
    eligibilityFailed: ev.eligibility.filter((c) => !c.passed),
    reasons: r.reasons,
  };
}
export type KeyFacts = ReturnType<typeof keyFacts>;

/** Allowed numbers for any LLM text about this file: the engine JSON plus numbers inside engine-written texts. */
export function allowedNumbers(file: ProjectFileDoc): number[] {
  const f = keyFacts(file);
  const engineTexts = [...[...f.reasons, ...f.risks].flatMap((x) => [x.textHi, x.fixHi, x.textEn, x.fixEn]), ...f.eligibilityFailed.map((c) => c.messageHi)];
  const factNums = Object.values(f).filter((v): v is number => typeof v === "number");
  return [...engineNumbers(file.result), ...factNums, ...engineTexts.flatMap((t) => numbersIn(t))];
}
