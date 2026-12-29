/** Retest items 11, 12 and 13: ramped weekly plan, the explained delay figure, configurable working capital. */
import { describe, expect, it } from "vitest";
import { messageTemplate, simulatedWeek } from "../../src/checkins/service.js";
import { unitWords } from "../../src/config/data.js";
import { checkinParamsFromConfig, paramsFromConfig } from "../../src/config/engineParams.js";
import { evaluateWeek, monthOfWeek, weeklyPlanUnits } from "../../src/engine/checkin.js";
import { toRupees } from "../../src/engine/money.js";
import { ProjectInputSchema } from "../../src/engine/types.js";
import { evaluateProject } from "../../src/engine/verdict.js";
import { keyFacts } from "../../src/outputs/facts.js";
import type { ProjectFileDoc } from "../../src/db/repositories.js";

/** The retested snack business: ₹40 a packet, 80 a day; three months of costs used to be ₹1,66,500 of a ₹2,46,500 project. */
const SNACKS = ProjectInputSchema.parse({
  scheme: "pmegp",
  businessType: "snacks",
  sector: "manufacturing",
  area: "urban",
  age: 28,
  gender: "female",
  capexItems: [{ name: "Fryer", amount: 80000 }],
  pricePerUnit: 40,
  rawMaterialPerUnit: 22,
  expectedUnitsPerDay: 80,
  dailyCapacity: 200,
  monthlyRent: 3000,
  monthlyWages: 7000,
  monthlyUtilities: 1500,
  monthlyOtherFixed: 500,
  monthlyHouseholdDrawings: 6000,
});
const params = paramsFromConfig();
const file = (p = params): ProjectFileDoc => {
  const result = evaluateProject(SNACKS, p);
  return { founderId: "t", input: SNACKS, result, profile: { name: "Sunita", education: "", location: "", existingLoans: false }, verdict: result.verdict, texts: {}, profileVersion: "t", plan: "full" };
};

describe("13: working capital", () => {
  it("is one month of raw material plus one month of fixed costs by default", () => {
    const p = evaluateProject(SNACKS, params).full.plan;
    expect(toRupees(p.workingCapitalP)).toBe(22 * 80 * 25 + 3000 + 7000 + 1500 + 500); // 44,000 + 12,000
    expect(toRupees(p.means.projectCostP)).toBe(80000 + 56000);
    expect(p.workingCapitalMonths).toEqual({ rawMaterial: 1, fixedCosts: 1 });
  });
  it("the months can be set for each business type", () => {
    const own = { ...params, ops: { ...params.ops, workingCapital: { ...params.ops.workingCapital, byBusiness: { snacks: { rawMaterial: 2 } } } } };
    expect(toRupees(evaluateProject(SNACKS, own).full.plan.workingCapitalP)).toBe(88000 + 12000);
    expect(toRupees(evaluateProject({ ...SNACKS, businessType: "tailoring" }, own).full.plan.workingCapitalP)).toBe(56000);
  });
  it("a large share of the project is flagged, with the percentage", () => {
    const f = keyFacts(file());
    expect(f.workingCapitalPct).toBe(41); // 56,000 of 1,36,000
    expect(f.workingCapitalHigh).toBe(true);
    const small = { ...params, ops: { ...params.ops, workingCapital: { default: { rawMaterial: 0.5, fixedCosts: 0.5 }, byBusiness: {} } } };
    expect(keyFacts(file(small)).workingCapitalHigh).toBe(false);
  });
});

describe("12: the delay test explains its figure", () => {
  it("the facts carry the working capital, what is kept for raw material, and what is left", () => {
    const f = keyFacts(file());
    expect(f.delayKeptForMaterial + f.delayBuffer).toBe(f.workingCapital);
    expect(f.delayKeptForMaterial).toBe(44000);
  });
  it("the risk text names both figures", () => {
    const risk = evaluateProject(SNACKS, params).full.risks.find((r) => r.code === "stress_delay");
    expect(risk?.textEn).toMatch(/₹56,000/);
    expect(risk?.textEn).toMatch(/₹12,000/);
    expect(risk?.textEn).toMatch(/raw material/);
    expect(risk?.textHi).toMatch(/₹56,000.*कच्चा माल.*₹12,000/);
  });
});

describe("11: the weekly plan follows the slow first months", () => {
  const plan = evaluateProject(SNACKS, params).full.plan;
  const check = checkinParamsFromConfig();
  it("weeks 1-4 are month 1 (50%), weeks 5-8 month 2 (75%), then the full plan", () => {
    expect([1, 4, 5, 8, 9, 13].map(monthOfWeek)).toEqual([1, 1, 2, 2, 3, 4]);
    expect([1, 4, 5, 8, 9, 13].map((w) => weeklyPlanUnits(plan, 6, w))).toEqual([240, 240, 360, 360, 480, 480]);
  });
  it("selling the plan for month 1 is on track, and the month estimate is the normal month", () => {
    const weeks = [1, 2, 3].map((week) => ({ week, unitsSold: 240, daysWorked: 6, problem: "none" }));
    const r = evaluateWeek(plan, weeks, 3, check);
    expect(r).toMatchObject({ expectedUnits: 240, rollingRatio: 1, status: "on_track" });
    expect(r.projectedMonthlyProfitP).toBe(plan.operatingProfitMonthlyP);
  });
  it("a window across two months adds up each week's own plan", () => {
    const weeks = [3, 4, 5].map((week) => ({ week, unitsSold: 240, daysWorked: 6, problem: "none" }));
    expect(evaluateWeek(plan, weeks, 5, check).windowPlanUnits).toBe(240 + 240 + 360);
  });
  it("the note says the estimate is for normal sales while sales are still growing", () => {
    const weeks = [{ week: 1, unitsSold: 240, daysWorked: 6, problem: "none" }];
    const r = evaluateWeek(plan, weeks, 1, check);
    expect(messageTemplate(r, unitWords("snacks"), "en")).toMatch(/from month 3/);
    expect(messageTemplate(r, unitWords("snacks"), "hi")).toMatch(/महीने 3 से/);
    const late = evaluateWeek(plan, [{ ...weeks[0], week: 9, unitsSold: 480 }], 9, check);
    expect(messageTemplate(late, unitWords("snacks"), "en")).not.toMatch(/month 3/);
    expect(simulatedWeek(file(), 1).unitsSold).toBeLessThan(300);
  });
});
