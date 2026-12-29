/** Verdict rules, smaller-loan search and ranked reasons. */
import { benchmarkFlags } from "./benchmarks.js";
import { personChecks, sizeChecks } from "./eligibility.js";
import { buildPlan } from "./finance.js";
import { formatInr, groupIndian, toPaise } from "./money.js";
import type { Benchmark, EngineParams } from "./params.js";
import { stressDelay, stressSales } from "./stress.js";
import type { EligibilityCheck, Evaluation, ProjectInput, ProjectResult, Reason, StressDelay } from "./types.js";

/** Evaluate the project at a given capex scale against all READY conditions. */
export function evaluateAt(
  input: ProjectInput,
  params: EngineParams,
  capexScale: number,
  person: EligibilityCheck[] = personChecks(input, params),
): Evaluation {
  const plan = buildPlan(input, params, capexScale);
  const sSales = stressSales(input, params, plan);
  const sDelay = stressDelay(input, params, plan);
  const eligibility = [...person, ...sizeChecks(input, params, plan)];
  const t = params.verdict;
  const checks = {
    minDscr: plan.dscrMin === null || plan.dscrMin >= t.minDscr,
    avgDscr: plan.dscrAvg === null || plan.dscrAvg >= t.avgDscr,
    stressCoversEmi: sSales.coversEmi,
    eligibility: eligibility.every((c) => c.passed),
  };
  const passes = checks.minDscr && checks.avgDscr && checks.stressCoversEmi && checks.eligibility;
  return {
    plan,
    stressSales: sSales,
    stressDelay: sDelay,
    eligibility,
    checks,
    passes,
    // A plan that passes but cannot survive a late start is "ready, with one risk": never a silent contradiction.
    risks: passes && !sDelay.canPay ? [delayReason(sDelay)] : [],
  };
}

/**
 * Binary search over the project size (capex scale) for the largest loan that passes.
 * Invariant: `lo` passes and `hi` fails; stops when their loans differ by <= precision.
 */
export function searchSmallerLoan(
  input: ProjectInput,
  params: EngineParams,
  person: EligibilityCheck[],
): (Evaluation & { boundaryFailLoanP: number; boundaryFailScale: number }) | null {
  const precisionP = toPaise(params.verdict.loanSearchPrecisionRupees);
  let lo = evaluateAt(input, params, params.verdict.minViableCapexFraction, person);
  if (!lo.passes) return null;
  let hi = evaluateAt(input, params, 1, person);
  if (hi.passes) return { ...hi, boundaryFailLoanP: hi.plan.means.loanP, boundaryFailScale: 1 };
  for (let i = 0; i < 80 && hi.plan.means.loanP - lo.plan.means.loanP > precisionP; i++) {
    const mid = evaluateAt(input, params, (lo.plan.capexScale + hi.plan.capexScale) / 2, person);
    if (mid.passes) lo = mid;
    else hi = mid;
  }
  return { ...lo, boundaryFailLoanP: hi.plan.means.loanP, boundaryFailScale: hi.plan.capexScale };
}

/** The late-start risk in words. Numbers come from the stress test. */
export function delayReason(d: StressDelay): Reason {
  const firstShort = d.months.findIndex((m) => m.cashP < 0) + 1;
  const pay = d.interestOnly ? { en: "rent, electricity and interest-only payments", hi: "किराया, बिजली और सिर्फ़ ब्याज की किस्त" } : { en: "rent, electricity and instalments", hi: "किराया, बिजली और किस्तें" };
  return {
    code: "stress_delay",
    rank: 8,
    textEn: `If work starts ${d.delayMonths} months late, money runs short in month ${firstShort}. In that time ${pay.en} cost ${formatInr(d.totalDueP)}, and sales are slow at first. Of your working money (${formatInr(d.workingCapitalP)}), ${formatInr(d.keptForMaterialP)} is for the first month's raw material, so ${formatInr(d.bufferP)} is left for this.`,
    textHi: `अगर काम ${d.delayMonths} महीने देर से शुरू हो, तो महीने ${firstShort} में पैसे कम पड़ेंगे। इस बीच ${pay.hi} में ${formatInr(d.totalDueP)} लगेंगे, और शुरू में बिक्री भी कम रहती है। चालू ख़र्च के ${formatInr(d.workingCapitalP)} में से पहले महीने का कच्चा माल (${formatInr(d.keptForMaterialP)}) निकालकर इसके लिए ${formatInr(d.bufferP)} बचते हैं।`,
    fixEn: "Keep some savings aside for the first months, or ask the bank for a longer period of interest-only payments.",
    fixHi: "शुरू के महीनों के लिए कुछ बचत अलग रखें, या बैंक से कहें कि सिर्फ़ ब्याज वाले महीने थोड़े और बढ़ा दे।",
  };
}

const fmtUnits = (n: number | null) => (n === null ? "-" : groupIndian(Math.ceil(n)));

const monthly = (surplusP: number) =>
  surplusP < 0
    ? { en: `your costs are ${formatInr(-surplusP)} a month more than your earnings`, hi: `महीने का ख़र्च कमाई से ${formatInr(-surplusP)} ज़्यादा है` }
    : { en: `after all costs you keep ${formatInr(surplusP)} a month`, hi: `सारे ख़र्च निकालकर महीने में ${formatInr(surplusP)} बचते हैं` };

/** Up to three ranked reasons, each with a concrete fix. Numbers come only from the evaluation. */
export function buildReasons(input: ProjectInput, params: EngineParams, ev: Evaluation, capped: boolean): Reason[] {
  const p = ev.plan;
  const out: Reason[] = [];
  for (const c of ev.eligibility.filter((x) => !x.passed)) {
    out.push({
      code: `eligibility_${c.id}`,
      rank: c.kind === "person" ? 1 : 2,
      textEn: c.messageEn,
      textHi: c.messageHi,
      fixEn:
        c.id === "min_age"
          ? "Wait until the minimum age, or apply through an eligible family member who will run the business."
          : c.id === "excluded_activity"
            ? "Choose an activity that is not on the negative list, or ask the DIC about other schemes."
            : c.id === "no_equipment" || c.id === "nothing_to_borrow"
              ? "Add the machines and equipment you will buy, with their prices."
            : "Reduce the project size to fit the scheme limit.",
      fixHi:
        c.id === "min_age"
          ? "न्यूनतम उम्र होने तक रुकें, या परिवार की किसी योग्य सदस्य के नाम से आवेदन करें जो कारोबार चलाएगी।"
          : c.id === "excluded_activity"
            ? "ऐसा काम चुनें जो मना किए गए कामों की सूची में न हो, या DIC से दूसरी योजनाओं के बारे में पूछें।"
            : c.id === "no_equipment" || c.id === "nothing_to_borrow"
              ? "जो मशीन और सामान ख़रीदेंगी, उन्हें दाम के साथ जोड़ें।"
            : "परियोजना छोटी करें ताकि वह योजना की सीमा में आ जाए।",
    });
  }
  if (p.contributionPerUnitP <= 0) {
    out.push({
      code: "negative_margin",
      rank: 3,
      textEn: `Price (${formatInr(p.priceP)}) does not cover raw material (${formatInr(p.rawMaterialPerUnitP)}) per unit.`,
      textHi: `एक नग का दाम (${formatInr(p.priceP)}) कच्चे माल का ख़र्च (${formatInr(p.rawMaterialPerUnitP)}) भी नहीं निकालता।`,
      fixEn: "Raise the price or find cheaper raw material.",
      fixHi: "दाम बढ़ाएँ या सस्ता कच्चा माल ढूँढें।",
    });
  }
  if (capped) {
    out.push({
      code: "sales_above_capacity",
      rank: 4,
      textEn: `Expected sales (${groupIndian(input.expectedUnitsPerDay)} a day) are more than the capacity (${fmtUnits(p.capacityPerDay)} a day). We used ${fmtUnits(p.unitsPerDay)} a day.`,
      textHi: `आपकी उम्मीद की बिक्री (रोज़ ${groupIndian(input.expectedUnitsPerDay)}) आपकी क्षमता (रोज़ ${fmtUnits(p.capacityPerDay)}) से ज़्यादा है। हमने रोज़ ${fmtUnits(p.unitsPerDay)} माना।`,
      fixEn: "Plan sales within what your machines and people can really serve each day.",
      fixHi: "उतनी ही बिक्री मानें जितनी आपकी मशीनें और लोग सच में रोज़ कर सकें।",
    });
  }
  if (p.operatingProfitMonthlyP < 0 && p.contributionPerUnitP > 0) {
    out.push({
      code: "below_break_even",
      rank: 5,
      textEn: `Monthly costs are not covered: you need ${fmtUnits(p.breakEvenUnitsPerDay)} units a day just to break even, you plan ${fmtUnits(p.unitsPerDay)}.`,
      textHi: `महीने का ख़र्च नहीं निकल रहा: सिर्फ़ ख़र्च निकालने के लिए रोज़ ${fmtUnits(p.breakEvenUnitsPerDay)} नग चाहिए, आपकी योजना रोज़ ${fmtUnits(p.unitsPerDay)} की है।`,
      fixEn: `Cut fixed costs (now ${formatInr(p.fixedMonthlyP)} a month) such as rent or wages before borrowing.`,
      fixHi: `लोन से पहले महीने के पक्के ख़र्च (अभी ${formatInr(p.fixedMonthlyP)}) जैसे किराया या मज़दूरी कम करें।`,
    });
  }
  if (!ev.checks.minDscr || !ev.checks.avgDscr) {
    out.push({
      code: "dscr_low",
      rank: 6,
      // plain words: she reads this; the bank's ratio (DSCR) is in the PDF tables
      textEn: `Profit is too thin for the loan: ${monthly(p.operatingProfitMonthlyP).en}, and the instalment is ${formatInr(p.emiP)}.`,
      textHi: `लोन के हिसाब से मुनाफ़ा कम है: ${monthly(p.operatingProfitMonthlyP).hi}, और किस्त ${formatInr(p.emiP)} की है।`,
      fixEn: `To cover costs and the instalment of ${formatInr(p.emiP)} you need about ${fmtUnits(p.unitsForCostsAndEmiPerDay)} sales a day; take a smaller loan or raise sales.`,
      fixHi: `ख़र्च और ${formatInr(p.emiP)} की किस्त भरने के लिए रोज़ लगभग ${fmtUnits(p.unitsForCostsAndEmiPerDay)} बिक्री चाहिए; छोटा लोन लें या बिक्री बढ़ाएँ।`,
    });
  }
  if (!ev.checks.stressCoversEmi) {
    const s = ev.stressSales;
    out.push({
      code: "stress_sales",
      rank: 7,
      textEn: `If sales fall by ${Math.round(s.salesDrop * 100)}%, ${monthly(s.operatingProfitMonthlyP).en}. That does not cover the instalment (${formatInr(s.emiP)}).`,
      textHi: `अगर बिक्री ${Math.round(s.salesDrop * 100)}% गिर जाए, तो ${monthly(s.operatingProfitMonthlyP).hi}। इससे किस्त (${formatInr(s.emiP)}) नहीं भर पाएगी।`,
      fixEn: `Keep a cushion of at least ${formatInr(s.monthlyShortfallP)} a month, or borrow less.`,
      fixHi: `हर महीने कम से कम ${formatInr(s.monthlyShortfallP)} की बचत अलग रखें, या कम लोन लें।`,
    });
  }
  if (!ev.stressDelay.canPay) out.push(delayReason(ev.stressDelay));
  return out.sort((a, b) => a.rank - b.rank).slice(0, 3);
}

export function evaluateProject(input: ProjectInput, params: EngineParams, bench: Benchmark | null = null): ProjectResult {
  const person = personChecks(input, params);
  const full = evaluateAt(input, params, 1, person);
  const capped = input.expectedUnitsPerDay > input.dailyCapacity;
  const flags = benchmarkFlags(input, bench);
  const edpTraining =
    input.scheme === "pmegp" && params.pmegp.edpMandatory
      ? {
          required: full.plan.means.projectCostP > toPaise(params.pmegp.edpOptionalMaxRupees),
          course:
            full.plan.means.projectCostP <= toPaise(params.pmegp.edpShortCourseMaxRupees)
              ? ("short" as const)
              : ("long" as const),
        }
      : null;
  const base = { input, benchmarkFlags: flags, edpTraining, salesCappedAtCapacity: capped };

  if (full.passes) return { verdict: "READY", full, suggested: null, minimum: null, reasons: [], ...base };

  if (person.some((c) => !c.passed)) {
    return {
      verdict: "NOT_YET",
      full,
      suggested: null,
      minimum: null,
      reasons: buildReasons(input, params, full, capped),
      ...base,
    };
  }

  const suggested = searchSmallerLoan(input, params, person);
  if (suggested) {
    return {
      verdict: "READY_WITH_SMALLER_LOAN",
      full,
      suggested,
      minimum: null,
      reasons: buildReasons(input, params, full, capped),
      ...base,
    };
  }
  const minimum = evaluateAt(input, params, params.verdict.minViableCapexFraction, person);
  return {
    verdict: "NOT_YET",
    full,
    suggested: null,
    minimum,
    reasons: buildReasons(input, params, full, capped),
    ...base,
  };
}

/**
 * Taiyaar picks the scheme; she does not have to know. Both schemes are worked out on her numbers.
 * PMEGP comes first (its subsidy later lowers the loan) when she is eligible and it is at least as good;
 * Mudra when it gives a better result (e.g. PMEGP's rules exclude her, or only Mudra is ready).
 */
export function recommendScheme(base: ProjectInput, params: EngineParams, bench: Benchmark | null = null): { scheme: "pmegp" | "mudra"; result: ProjectResult } {
  const rank = (r: ProjectResult) => (r.verdict === "READY" ? (r.full.risks.length ? 3 : 4) : r.verdict === "READY_WITH_SMALLER_LOAN" ? 2 : 1);
  const p = evaluateProject({ ...base, scheme: "pmegp" }, params, bench);
  const m = evaluateProject({ ...base, scheme: "mudra" }, params, bench);
  const pmegpEligible = p.full.eligibility.filter((c) => c.kind === "person").every((c) => c.passed);
  if (pmegpEligible && rank(p) >= rank(m)) return { scheme: "pmegp", result: p };
  if (rank(m) >= rank(p)) return { scheme: "mudra", result: m };
  return { scheme: "pmegp", result: p };
}
