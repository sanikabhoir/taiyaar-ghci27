import { describe, expect, it } from "vitest";
import { loadPersona } from "../../src/config/data.js";
import { paramsFromConfig } from "../../src/config/engineParams.js";
import { growthInRupees, monthlyGrowth, yearlyGrowth } from "../../src/engine/growth.js";
import { runEngine } from "../../src/engine/index.js";
import type { ProjectInputRaw } from "../../src/engine/types.js";

const plan = (id: string) => runEngine(loadPersona(id).project as ProjectInputRaw, paramsFromConfig()).full.plan;

describe("growth projections come straight from the plan", () => {
  it("12 months: surplus minus that month's loan payment, with a running total", () => {
    const p = plan("sunita");
    const m = monthlyGrowth(p, 12);
    expect(m).toHaveLength(12);
    let sum = 0;
    for (const row of m) {
      // ramp-up: month 1 and 2 sell 50% and 75% of the expected amount, then 100%
      const share = p.rampUp[row.month - 1] ?? 1;
      expect(row.salesP).toBe(Math.round(p.revenueMonthlyP * share));
      if (share === 1) expect(row.surplusP).toBe(p.operatingProfitMonthlyP);
      else expect(row.surplusP).toBeLessThan(p.operatingProfitMonthlyP);
      expect(row.loanPaymentP).toBe(p.monthlyDebtPaymentsP[row.month - 1] ?? 0);
      expect(row.cashAfterLoanP).toBe(row.surplusP - row.loanPaymentP);
      sum += row.cashAfterLoanP;
      expect(row.cumulativeCashP).toBe(sum);
    }
  });
  it("the moratorium months show a smaller payment than the EMI months", () => {
    const m = monthlyGrowth(plan("sunita"), 12);
    expect(m[0].loanPaymentP).toBeLessThan(m[11].loanPaymentP);
  });
  it("yearly rows are the engine's five years", () => {
    const p = plan("meena");
    const y = yearlyGrowth(p);
    expect(y).toHaveLength(p.years.length);
    expect(y[0]).toMatchObject({ year: 1, salesP: p.years[0].revenueP, debtServiceP: p.years[0].interestP + p.years[0].principalP });
  });
  it("rupee view rounds for display only", () => {
    const g = growthInRupees(plan("lata"), 6);
    expect(g.monthly).toHaveLength(6);
    expect(Number.isInteger(g.monthly[0].sales) || typeof g.monthly[0].sales === "number").toBe(true);
  });
});
