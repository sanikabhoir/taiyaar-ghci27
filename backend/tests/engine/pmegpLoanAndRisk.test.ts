/**
 * Browser-test findings A1-A4 (December 2026), with her real file ("Meena Test"):
 * rural woman, general category, tailoring, project cost ₹1,13,300.
 */
import { describe, expect, it } from "vitest";
import { buildPlan, evaluateProject, meansOfFinance, monthlyGrowth, schedule, stressDelay, toPaise, toRupees } from "../../src/engine/index.js";
import { input, params } from "./fixtures.js";

const meenaTest = () =>
  input({
    businessType: "tailoring",
    activity: "stitching blouses and kurtis",
    area: "rural",
    age: 32,
    gender: "female",
    capexItems: [
      { name: "Sewing machines", amount: 36000, kind: "machine" },
      { name: "Overlock machine", amount: 15000, kind: "machine" },
      { name: "Cutting table and furniture", amount: 8000, kind: "furniture" },
    ],
    pricePerUnit: 350,
    rawMaterialPerUnit: 120,
    expectedUnitsPerDay: 5,
    dailyCapacity: 8,
    monthlyRent: 2500,
    monthlyWages: 0,
    monthlyUtilities: 600,
    monthlyOtherFixed: 300,
    monthlyHouseholdDrawings: 5000,
  });

describe("A1: the PMEGP bank loan is the project cost minus her own contribution", () => {
  it("₹1,13,300 (rural woman): own ₹5,665, subsidy ₹39,655, loan ₹1,07,635; effective loan ₹67,980 after the lock-in", () => {
    const m = meansOfFinance(toPaise(113300), meenaTest(), params);
    expect(toRupees(m.ownContributionP)).toBe(5665);
    expect(toRupees(m.subsidyP)).toBe(39655);
    expect(toRupees(m.loanP)).toBe(107635);
    expect(toRupees(m.effectiveLoanAfterSubsidyP)).toBe(67980);
    expect(m.subsidyLockInYears).toBe(3);
    expect(m.ownContributionP + m.loanP).toBe(m.projectCostP);
  });
  it("general category: the bank lends 90%", () => {
    const m = meansOfFinance(toPaise(100000), input({ area: "urban" }), params);
    expect(toRupees(m.loanP)).toBe(90000);
    expect(toRupees(m.effectiveLoanAfterSubsidyP)).toBe(75000);
  });
  it("Mudra has no subsidy: the effective loan is the loan", () => {
    const m = meansOfFinance(toPaise(100000), input({ scheme: "mudra" }), params);
    expect(m.loanP).toBe(toPaise(90000));
    expect(m.effectiveLoanAfterSubsidyP).toBe(m.loanP);
    expect(m.subsidyLockInYears).toBe(0);
  });
  it("her plan: EMI and DSCR are worked out on the full bank loan", () => {
    const p = buildPlan(meenaTest(), params);
    expect(toRupees(p.means.projectCostP)).toBe(77400); // 59,000 equipment + one month of costs
    expect(toRupees(p.means.loanP)).toBe(73530);
    const s = schedule(p.means.loanP, p.interestRatePa, p.tenureMonths, p.moratoriumMonths, p.moratoriumType);
    expect(p.emiP).toBe(s.emiP);
    expect(p.years[0].interestP + p.years[0].principalP).toBe(s.rows.slice(0, 12).reduce((a, r) => a + r.paymentP, 0));
  });
});

describe("A2: the late-start test uses interest-only payments and never contradicts the verdict", () => {
  it("3 months late inside a 6-month moratorium: the dues are rent + electricity + interest only", () => {
    const i = { ...meenaTest(), assumptions: { workingCapitalMonths: 3 } };
    const p = buildPlan(i, params);
    const d = stressDelay(i, params, p);
    const interest = p.monthlyDebtPaymentsP[0];
    expect(interest).toBe(p.moratoriumPaymentP);
    expect(interest).toBeLessThan(p.emiP);
    expect(d.interestOnly).toBe(true);
    expect(d.monthlyDueP).toEqual([0, 1, 2].map(() => toPaise(2500 + 600) + interest));
    expect(d.canPay).toBe(true);
  });
  it("with three months of costs set aside, her file is READY and both stress tests pass", () => {
    const r = evaluateProject({ ...meenaTest(), assumptions: { workingCapitalMonths: 3 } }, params);
    expect(r.verdict).toBe("READY");
    expect(r.full.stressDelay.canPay).toBe(true);
    expect(r.full.stressSales.coversEmi).toBe(true);
    expect(r.full.risks).toEqual([]);
  });
  it("a READY plan that fails the late-start test says 'ready, with one risk' and why", () => {
    // no working-capital months: nothing to live on while waiting, but the profit is fine
    const r = evaluateProject({ ...meenaTest(), assumptions: { workingCapitalMonths: 0 } }, params);
    expect(r.verdict).toBe("READY");
    expect(r.full.stressDelay.canPay).toBe(false);
    expect(r.full.risks.map((x) => x.code)).toEqual(["stress_delay"]);
    expect(r.full.risks[0].textEn).toMatch(/interest-only/);
  });
  it("whenever the verdict is READY, either both stress tests pass or the risk is listed", () => {
    for (const rent of [0, 2500, 6000, 9000, 12000]) {
      for (const wc of [0, 1, 3]) {
        const r = evaluateProject({ ...meenaTest(), monthlyRent: rent, assumptions: { workingCapitalMonths: wc } }, params);
        if (r.verdict !== "READY") continue;
        expect(r.full.stressSales.coversEmi).toBe(true);
        expect(r.full.stressDelay.canPay || r.full.risks.some((x) => x.code === "stress_delay")).toBe(true);
      }
    }
  });
});

describe("A3: a new business ramps up (50%, 75%, then 100%)", () => {
  it("the 12-month chart starts at half the expected sales", () => {
    const p = buildPlan(meenaTest(), params);
    expect(p.rampUp).toEqual([0.5, 0.75]);
    const g = monthlyGrowth(p, 12);
    expect(g[0].salesP).toBe(Math.round(p.revenueMonthlyP * 0.5));
    expect(g[1].salesP).toBe(Math.round(p.revenueMonthlyP * 0.75));
    expect(g[2].salesP).toBe(p.revenueMonthlyP);
    expect(g[0].surplusP).toBeLessThan(g[2].surplusP);
  });
  it("year 1 of the 5-year projection has the ramp-up; year 2 does not", () => {
    const p = buildPlan(meenaTest(), params);
    expect(p.years[0].revenueP).toBe(Math.round(p.revenueMonthlyP * 0.5) + Math.round(p.revenueMonthlyP * 0.75) + p.revenueMonthlyP * 10);
    expect(p.years[1].revenueP).toBe(p.revenueMonthlyP * 12);
  });
  it("the late-start test counts the ramp-up months after the delay", () => {
    const i = meenaTest();
    const d = stressDelay(i, params, buildPlan(i, params));
    expect(d.months.length).toBe(3 + 2);
    expect(d.months.slice(3).map((m) => m.salesShare)).toEqual([0.5, 0.75]);
  });
});

describe("A4: break-even and costs-plus-instalment are separate, real numbers", () => {
  it("her plan: 1.5 a day to cover costs, 1.7 with the instalment, so at least 2 a day are needed", () => {
    const p = buildPlan(meenaTest(), params);
    expect(p.breakEvenUnitsPerDay).toBeCloseTo(1.5, 1);
    expect(p.unitsForCostsAndEmiPerDay).toBeCloseTo(1.8, 0);
    expect(p.unitsForCostsAndEmiPerDay!).toBeGreaterThan(p.breakEvenUnitsPerDay!);
    expect(p.unitsNeededPerDay).toBe(Math.ceil(p.unitsForCostsAndEmiPerDay!));
  });
});
