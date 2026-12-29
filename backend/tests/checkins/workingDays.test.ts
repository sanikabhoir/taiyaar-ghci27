/** A5: the check-in monthly estimate used weeks × 4.33 while the plan uses 25 working days a month. */
import { describe, expect, it } from "vitest";
import { checkinParamsFromConfig, paramsFromConfig } from "../../src/config/engineParams.js";
import { loadPersona } from "../../src/config/data.js";
import { evaluateWeek } from "../../src/engine/checkin.js";
import { applyRate } from "../../src/engine/money.js";
import { buildPlan, ProjectInputSchema } from "../../src/engine/index.js";

const params = checkinParamsFromConfig();
const plan = { ...buildPlan(ProjectInputSchema.parse(loadPersona("sunita").project), paramsFromConfig()), rampUp: [] }; // from month 3

describe("one rule everywhere: working days per month from config", () => {
  it("selling exactly the plan for 3 weeks of 6 days gives exactly the plan's monthly surplus", () => {
    const weeks = [1, 2, 3].map((w) => ({ week: w, unitsSold: plan.unitsPerDay * 6, daysWorked: 6, problem: "none" }));
    const r = evaluateWeek(plan, weeks, 3, params);
    expect(plan.workingDaysPerMonth).toBe(25);
    expect(r.projectedMonthlyProfitP).toBe(plan.operatingProfitMonthlyP);
  });
  it("the month estimate is sales per day worked × 25 working days", () => {
    const weeks = [
      { week: 1, unitsSold: 40, daysWorked: 5, problem: "none" },
      { week: 2, unitsSold: 60, daysWorked: 6, problem: "none" },
    ];
    const r = evaluateWeek(plan, weeks, 2, params);
    const perDay = 100 / 11;
    expect(r.projectedMonthlyProfitP).toBe(applyRate(plan.contributionPerUnitP, perDay * 25) - plan.fixedMonthlyP - plan.drawingsMonthlyP);
  });
});
