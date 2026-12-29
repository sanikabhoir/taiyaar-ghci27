import { describe, expect, it } from "vitest";
import { listPersonas, loadBenchmark } from "../../src/config/data.js";
import {
  benchmarkFlags,
  buildReasons,
  engineNumbers,
  evaluateAt,
  matchExcludedActivity,
  personChecks,
  runEngine,
  searchSmallerLoan,
  stressDelay,
  stressSales,
  toPaise,
  toRupees,
} from "../../src/engine/index.js";
import type { BusinessType, ProjectInputRaw } from "../../src/engine/types.js";
import { input, params } from "./fixtures.js";

const personas = listPersonas();

describe("persona verdicts", () => {
  it("has all five personas", () => {
    expect(personas.map((p) => p.id).sort()).toEqual(["farah", "lata", "meena", "rekha", "sunita"]);
  });

  for (const p of listPersonas()) {
    it(`${p.name} -> ${p.expected_verdict}`, () => {
      const raw = p.project as ProjectInputRaw;
      const r = runEngine(raw, params, loadBenchmark(raw.businessType as BusinessType));
      expect(r.verdict).toBe(p.expected_verdict);
    });
  }

  it("Meena: smaller loan passes and sits within ₹1,000 of the failing boundary", () => {
    const meena = personas.find((p) => p.id === "meena")!;
    const r = runEngine(meena.project as ProjectInputRaw, params);
    expect(r.verdict).toBe("READY_WITH_SMALLER_LOAN");
    const s = r.suggested!;
    expect(s.passes).toBe(true);
    expect(s.plan.means.loanP).toBeLessThan(r.full.plan.means.loanP);
    expect(s.boundaryFailLoanP - s.plan.means.loanP).toBeLessThanOrEqual(toPaise(1000));
    expect(s.boundaryFailLoanP).toBeGreaterThan(s.plan.means.loanP);
    // the failing side of the boundary really fails
    expect(evaluateAt(r.input, params, s.boundaryFailScale).passes).toBe(false);
    expect(evaluateAt(r.input, params, s.plan.capexScale).passes).toBe(true);
    expect(r.reasons.map((x) => x.code)).toContain("stress_sales");
  });

  it("Lata gets Mudra Kishore", () => {
    const lata = personas.find((p) => p.id === "lata")!;
    const r = runEngine(lata.project as ProjectInputRaw, params);
    expect(r.full.plan.mudraCategory).toBe("kishore");
    expect(r.edpTraining).toBeNull();
  });

  it("Farah: NOT_YET with ranked reasons and fixes, plus a benchmark flag", () => {
    const farah = personas.find((p) => p.id === "farah")!;
    const raw = farah.project as ProjectInputRaw;
    const r = runEngine(raw, params, loadBenchmark("beauty_parlour"));
    expect(r.verdict).toBe("NOT_YET");
    expect(r.minimum).not.toBeNull();
    expect(r.minimum!.passes).toBe(false);
    expect(r.reasons.length).toBeGreaterThan(0);
    expect(r.reasons.length).toBeLessThanOrEqual(3);
    expect(r.reasons[0].code).toBe("sales_above_capacity");
    for (const reason of r.reasons) {
      expect(reason.fixHi.length).toBeGreaterThan(10);
      expect(reason.fixEn.length).toBeGreaterThan(10);
    }
    expect(r.benchmarkFlags.map((f) => f.field)).toContain("expectedUnitsPerDay");
    expect(r.salesCappedAtCapacity).toBe(true);
  });

  it("Rekha: fails hard eligibility (age) first", () => {
    const rekha = personas.find((p) => p.id === "rekha")!;
    const r = runEngine(rekha.project as ProjectInputRaw, params);
    expect(r.verdict).toBe("NOT_YET");
    expect(r.reasons[0].code).toBe("eligibility_min_age");
    expect(r.suggested).toBeNull();
  });

  it("Sunita: READY with PMEGP EDP training required", () => {
    const s = personas.find((p) => p.id === "sunita")!;
    const r = runEngine(s.project as ProjectInputRaw, params);
    expect(r.verdict).toBe("READY");
    expect(r.edpTraining).toEqual({ required: true, course: "short" }); // the project is under the limit for the short course
    expect(r.reasons).toEqual([]);
  });
});

describe("eligibility hard checks", () => {
  it("excluded activities are matched case-insensitively", () => {
    expect(matchExcludedActivity("Liquor shop", params.pmegp.excludedActivities)).toBe("liquor");
    expect(matchExcludedActivity("namkeen", params.pmegp.excludedActivities)).toBeNull();
    const r = runEngine({ ...input(), activity: "beedi rolling" } as ProjectInputRaw, params);
    expect(r.verdict).toBe("NOT_YET");
    expect(r.reasons[0].code).toBe("eligibility_excluded_activity");
    expect(r.reasons[0].fixHi).toContain("मना किए गए कामों");
    expect(r.reasons[0].fixEn).toContain("negative list");
  });

  it("PMEGP project ceiling: a too-big service project can be fixed by a smaller loan", () => {
    const big = input({
      sector: "service",
      businessType: "beauty_parlour",
      capexItems: [{ name: "Fit-out", amount: 2500000 }],
      pricePerUnit: 1000,
      rawMaterialPerUnit: 100,
      expectedUnitsPerDay: 30,
      dailyCapacity: 200,
    });
    const r = runEngine(big as ProjectInputRaw, params);
    expect(r.full.eligibility.find((c) => c.id === "project_ceiling")!.passed).toBe(false);
    expect(r.verdict).toBe("READY_WITH_SMALLER_LOAN");
    expect(r.suggested!.plan.means.projectCostP).toBeLessThanOrEqual(toPaise(2000000));
    expect(r.reasons.map((x) => x.code)).toContain("eligibility_project_ceiling");
  });

  it("Mudra: above Tarun Plus limit fails; Tarun Plus needs repeat borrower", () => {
    const huge = input({ scheme: "mudra", capexItems: [{ name: "Plant", amount: 3000000 }], expectedUnitsPerDay: 20 });
    const ev = evaluateAt(huge, params, 1);
    expect(ev.eligibility.find((c) => c.id === "mudra_limit")!.passed).toBe(false);
    const tp = input({ scheme: "mudra", capexItems: [{ name: "Plant", amount: 1400000 }], expectedUnitsPerDay: 20 });
    expect(evaluateAt(tp, params, 1).plan.mudraCategory).toBe("tarun_plus");
    expect(evaluateAt(tp, params, 1).eligibility[1].passed).toBe(false);
    const tpRepeat = { ...tp, isRepeatBorrower: true };
    expect(evaluateAt(tpRepeat, params, 1).eligibility[1].passed).toBe(true);
    expect(personChecks(tp, params).map((c) => c.id)).toEqual(["min_age"]);
  });
});

describe("stress tests", () => {
  it("25% sales drop: reports cover and shortfall", () => {
    const i = input({ expectedUnitsPerDay: 10 });
    const ev = evaluateAt(i, params, 1);
    const s = stressSales(i, params, ev.plan);
    expect(s.salesDrop).toBe(0.25);
    expect(s.unitsPerDay).toBe(7.5);
    expect(s.coversEmi).toBe(s.operatingProfitMonthlyP >= s.emiP);
    expect(s.monthlyShortfallP).toBe(Math.max(0, s.emiP - s.operatingProfitMonthlyP));
  });
  it("3-month delay with no moratorium and a big EMI shows shortfall months", () => {
    const i = input({
      capexItems: [{ name: "Machine", amount: 2000000 }],
      monthlyWages: 0,
      assumptions: { moratoriumType: "none" },
    });
    const plan = evaluateAt(i, params, 1).plan;
    const d = stressDelay(i, params, plan);
    expect(d.delayMonths).toBe(3);
    expect(d.monthlyDueP[0]).toBe(toPaise(1500) + plan.emiP);
    expect(d.canPay).toBe(false);
    expect(d.shortfallMonths).toBeGreaterThan(0);
    expect(d.monthsOfSalesBeforeFullEmi).toBe(0);
    const r = runEngine(i as ProjectInputRaw, params);
    expect(r.full.stressDelay.canPay).toBe(false);
  });
  it("with an interest-only moratorium and three months of costs kept aside, the delay is affordable", () => {
    const i = input({ assumptions: { workingCapitalMonths: 3 } });
    const d = stressDelay(i, params, evaluateAt(i, params, 1).plan);
    expect(d.canPay).toBe(true);
    expect(d.monthsOfSalesBeforeFullEmi).toBe(3);
  });
});

describe("reasons cover every failure kind", () => {
  it("negative margin, below break-even, DSCR, stress and delay reasons", () => {
    const bad = input({
      pricePerUnit: 40,
      rawMaterialPerUnit: 50,
      capexItems: [{ name: "Machine", amount: 1000000 }],
      assumptions: { moratoriumType: "none" },
    });
    const r = runEngine(bad as ProjectInputRaw, params);
    expect(r.verdict).toBe("NOT_YET");
    expect(r.reasons[0].code).toBe("negative_margin");
    const thin = input({
      expectedUnitsPerDay: 1,
      capexItems: [{ name: "Machine", amount: 1500000 }],
      assumptions: { moratoriumType: "none" },
    });
    const codes = new Set<string>();
    const ev = evaluateAt(thin, params, 1);
    for (const x of buildReasons(thin, params, ev, false)) codes.add(x.code);
    // a plan whose only problem is the start-delay cushion
    const delayOnly = {
      ...ev,
      checks: { minDscr: true, avgDscr: true, stressCoversEmi: true, eligibility: true },
      plan: { ...ev.plan, operatingProfitMonthlyP: 1, contributionPerUnitP: 1 },
      stressDelay: { ...ev.stressDelay, canPay: false },
    };
    const delay = buildReasons(thin, params, delayOnly, false);
    expect(delay.map((x) => x.code)).toEqual(["stress_delay"]);
    expect(delay[0].fixHi).toContain("सिर्फ़ ब्याज");
    expect(delay[0].fixEn.toLowerCase()).toContain("interest-only");
    expect([...codes]).toEqual(expect.arrayContaining(["below_break_even", "dscr_low", "stress_sales"]));
  });
});

describe("smaller-loan search", () => {
  it("returns null when even the minimum project fails, and the full plan when it passes", () => {
    const hopeless = input({ pricePerUnit: 10, rawMaterialPerUnit: 50 });
    expect(searchSmallerLoan(hopeless, params, personChecks(hopeless, params))).toBeNull();
    const fine = input();
    const s = searchSmallerLoan(fine, params, personChecks(fine, params))!;
    expect(s.plan.capexScale).toBe(1);
  });
});

describe("benchmarks and numbers", () => {
  it("flags values below and above range, never blocks", () => {
    const flags = benchmarkFlags(input({ pricePerUnit: 5, expectedUnitsPerDay: 5000 }), loadBenchmark("snacks"));
    expect(flags.map((f) => f.field)).toEqual(expect.arrayContaining(["pricePerUnit", "expectedUnitsPerDay"]));
    expect(flags.find((f) => f.field === "pricePerUnit")!.messageHi).toContain("कम");
    expect(benchmarkFlags(input(), null)).toEqual([]);
  });
  it("engineNumbers converts paise to rupees and rates to percents", () => {
    const nums = engineNumbers({ emiP: 888488, rate: 0.25, nested: [{ x: 7 }] });
    expect(nums).toEqual(expect.arrayContaining([8885, 0.25, 25, 7]));
    const r = runEngine(listPersonas()[2].project as ProjectInputRaw, params);
    expect(engineNumbers(r)).toContain(toRupees(r.full.plan.emiP));
  });
});

describe("engine messages are pure Hindi / pure English", () => {
  it("every reason, fix and eligibility message for every persona", async () => {
    const { listPersonas } = await import("../../src/config/data.js");
    const { runEngine } = await import("../../src/engine/index.js");
    const { paramsFromConfig } = await import("../../src/config/engineParams.js");
    const { isPureLanguage } = await import("../../src/lib/lang.js");
    for (const p of listPersonas()) {
      const r = runEngine(p.project as never, paramsFromConfig());
      for (const x of r.reasons) {
        for (const t of [x.textHi, x.fixHi]) expect(isPureLanguage(t, "hi"), t).toBe(true);
        for (const t of [x.textEn, x.fixEn]) expect(isPureLanguage(t, "en"), t).toBe(true);
      }
      for (const c of r.full.eligibility) {
        expect(isPureLanguage(c.messageHi, "hi"), c.messageHi).toBe(true);
        expect(isPureLanguage(c.messageEn, "en"), c.messageEn).toBe(true);
      }
    }
  });
});
