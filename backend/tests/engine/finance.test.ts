import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  buildPlan,
  emi,
  formatInr,
  groupIndian,
  isSpecialCategory,
  meansOfFinance,
  mudraCategory,
  schedule,
  toPaise,
  toRupees,
} from "../../src/engine/index.js";
import { input, params, simpleParams } from "./fixtures.js";

describe("EMI (hand-calculated)", () => {
  it("₹1,00,000 at 12% for 12 months = ₹8,884.88", () => {
    expect(emi(toPaise(100000), 0.12, 12)).toBe(888488);
  });
  it("₹1,00,000 at 9% for 24 months = ₹4,568.47", () => {
    expect(emi(toPaise(100000), 0.09, 24)).toBe(456847);
  });
  it("₹5,00,000 at 11% for 54 months = ₹11,780.74", () => {
    // r = 0.11/12; EMI = P r (1+r)^n / ((1+r)^n - 1) = 11780.7437 (40-digit decimal calculation)
    expect(emi(toPaise(500000), 0.11, 54)).toBe(1178074);
  });
  it("zero rate divides evenly; zero principal or months gives zero", () => {
    expect(emi(toPaise(1200), 0, 12)).toBe(toPaise(100));
    expect(emi(0, 0.11, 12)).toBe(0);
    expect(emi(toPaise(1000), 0.11, 0)).toBe(0);
  });
});

describe("repayment schedule", () => {
  it("clears the loan exactly and charges interest-only during moratorium", () => {
    const P = toPaise(300000);
    const s = schedule(P, 0.11, 60, 6, "interest_only");
    expect(s.rows).toHaveLength(60);
    const principal = s.rows.reduce((a, r) => a + r.principalP, 0);
    expect(principal).toBe(P);
    expect(s.rows[59].balanceP).toBe(0);
    for (let m = 0; m < 6; m++) expect(s.rows[m].principalP).toBe(0);
    expect(s.moratoriumPaymentP).toBe(Math.round(P * (0.11 / 12)));
    expect(s.emiP).toBe(emi(P, 0.11, 54));
  });
  it("no moratorium starts EMI in month 1", () => {
    const s = schedule(toPaise(100000), 0.12, 12, 6, "none");
    expect(s.moratoriumPaymentP).toBe(0);
    expect(s.rows[0].paymentP).toBe(888488);
  });
});

describe("means of finance", () => {
  it("PMEGP rates come from config by category and area", () => {
    const cost = toPaise(1000000);
    const gU = meansOfFinance(cost, input({ area: "urban" }), params);
    expect(gU.ownContributionRate).toBe(0.1);
    expect(gU.subsidyRate).toBe(0.15);
    const wR = meansOfFinance(cost, input({ area: "rural", gender: "female" }), params);
    expect(wR.ownContributionRate).toBe(0.05);
    expect(wR.subsidyRate).toBe(0.35);
    expect(wR.specialCategory).toBe(true);
    const scU = meansOfFinance(cost, input({ socialCategory: "sc" }), params);
    expect(scU.subsidyRate).toBe(0.25);
    const gR = meansOfFinance(cost, input({ area: "rural" }), params);
    expect(gR.subsidyRate).toBe(0.25);
  });
  it("other special categories (e.g. ex-servicemen) count as special", () => {
    expect(isSpecialCategory(input({ otherSpecialCategories: ["ex_servicemen"] }), params)).toBe(true);
    expect(isSpecialCategory(input(), params)).toBe(false);
  });
  it("Mudra has no subsidy", () => {
    const m = meansOfFinance(toPaise(200000), input({ scheme: "mudra" }), params);
    expect(m.subsidyP).toBe(0);
    expect(m.ownContributionP + m.loanP).toBe(toPaise(200000));
  });
  it("A1: own + bank loan always equals project cost; the subsidy only lowers the effective loan (property)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 500_000_000 }),
        fc.constantFrom("pmegp" as const, "mudra" as const),
        fc.constantFrom("urban" as const, "rural" as const),
        fc.constantFrom("male" as const, "female" as const),
        (costP, scheme, area, gender) => {
          const m = meansOfFinance(costP, input({ scheme, area, gender }), params);
          return (
            m.ownContributionP + m.loanP === costP &&
            m.effectiveLoanAfterSubsidyP === Math.max(0, m.loanP - m.subsidyP) &&
            Number.isInteger(m.loanP) &&
            m.loanP >= 0
          );
        },
      ),
    );
  });
  it("Mudra category by loan size", () => {
    expect(mudraCategory(toPaise(50000), params)).toBe("shishu");
    expect(mudraCategory(toPaise(50001), params)).toBe("kishore");
    expect(mudraCategory(toPaise(500000), params)).toBe("kishore");
    expect(mudraCategory(toPaise(700000), params)).toBe("tarun");
    expect(mudraCategory(toPaise(1500000), params)).toBe("tarun_plus");
    expect(mudraCategory(toPaise(2500000), params)).toBeNull();
  });
});

describe("plan: P&L, break-even, DSCR", () => {
  it("DSCR on a hand-checkable example = 1.33", () => {
    // capex 1,00,000, no working capital, general urban PMEGP: own 10% -> the bank lends 90,000 (the 15%
    // subsidy is held by the bank, not taken off the loan). 0% interest, 12 months, no moratorium, no
    // ramp-up -> EMI 7,500. Contribution (100-50)*10*25 = 12,500; fixed 2,500 -> surplus 10,000/month.
    // DSCR = 1,20,000 / 90,000 = 1.33.
    const p = buildPlan(
      input({
        assumptions: { interestRatePa: 0, tenureMonths: 12, moratoriumType: "none", workingCapitalMonths: 0 },
      }),
      { ...simpleParams, ops: { ...simpleParams.ops, rampUp: [] } },
    );
    expect(toRupees(p.means.loanP)).toBe(90000);
    expect(toRupees(p.emiP)).toBe(7500);
    expect(toRupees(p.operatingProfitMonthlyP)).toBe(10000);
    expect(p.years).toHaveLength(1);
    expect(p.dscrMin).toBe(1.33);
    expect(p.dscrAvg).toBe(1.33);
    // break-even: 2,500 / (50 * 25) = 2 units/day; with EMI: 10,000 / 1,250 = 8
    expect(p.breakEvenUnitsPerDay).toBe(2);
    expect(p.unitsForCostsAndEmiPerDay).toBe(8);
    expect(p.unitsNeededPerDay).toBe(8);
  });
  it("working capital = 1 month of raw material + 1 month of fixed costs (config)", () => {
    const p = buildPlan(input(), params);
    // raw 50*10*25 = 12,500; + wages 1,000 + rent 1,000 + utilities 500 = 15,000
    expect(toRupees(p.workingCapitalP)).toBe(15000);
    expect(toRupees(p.means.projectCostP)).toBe(115000);
  });
  it("sales are capped at daily capacity", () => {
    const p = buildPlan(input({ expectedUnitsPerDay: 50, dailyCapacity: 20 }), params);
    expect(p.unitsPerDay).toBe(20);
  });
  it("no loan gives null DSCR; negative contribution gives null break-even", () => {
    const p = buildPlan(input({ capexItems: [{ name: "x", amount: 0 }], assumptions: { workingCapitalMonths: 0 } }), params);
    expect(p.means.loanP).toBe(0);
    expect(p.dscrMin).toBeNull();
    expect(p.dscrAvg).toBeNull();
    const q = buildPlan(input({ pricePerUnit: 40, rawMaterialPerUnit: 50 }), params);
    expect(q.breakEvenUnitsPerDay).toBeNull();
  });
  it("tax is applied only on positive profit", () => {
    const taxed = { ...params, ops: { ...params.ops, taxRate: 0.1 } };
    const p = buildPlan(input({ expectedUnitsPerDay: 20 }), taxed);
    expect(p.years[0].taxP).toBeGreaterThan(0);
    const loss = buildPlan(input({ expectedUnitsPerDay: 0 }), taxed);
    expect(loss.years[0].taxP).toBe(0);
  });
  it("more realised sales never lowers DSCR (property)", () => {
    fc.assert(
      fc.property(fc.double({ min: 0.1, max: 2, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (f, extra) => {
        const i = input({ expectedUnitsPerDay: 15 });
        const a = buildPlan(i, params, 1, f);
        const b = buildPlan(i, params, 1, f + extra);
        return (b.dscrMin ?? Infinity) >= (a.dscrMin ?? Infinity) && (b.dscrAvg ?? Infinity) >= (a.dscrAvg ?? Infinity);
      }),
    );
  });
  it("a near-zero rate gives the same EMI as zero (found by the property below, seed -557622599)", () => {
    expect(emi(60588671, 2.1501077727149226e-172, 2)).toBe(emi(60588671, 0, 2));
  });
  it("a higher interest rate never lowers EMI (property)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 100_000_000 }),
        fc.double({ min: 0, max: 0.3, noNaN: true }),
        fc.double({ min: 0, max: 0.2, noNaN: true }),
        fc.integer({ min: 1, max: 120 }),
        (P, r, dr, n) => emi(P, r + dr, n) >= emi(P, r, n),
      ),
    );
  });
});

describe("formatting", () => {
  it("Indian digit grouping", () => {
    expect(groupIndian(0)).toBe("0");
    expect(groupIndian(999)).toBe("999");
    expect(groupIndian(1000)).toBe("1,000");
    expect(groupIndian(123456)).toBe("1,23,456");
    expect(groupIndian(12345678)).toBe("1,23,45,678");
    expect(groupIndian(-150000)).toBe("-1,50,000");
    expect(formatInr(toPaise(211478.4))).toBe("₹2,11,478");
    expect(toRupees(-150)).toBe(-2);
  });
});
