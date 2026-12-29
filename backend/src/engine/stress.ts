/** Stress tests: (a) lower sales, (b) zero revenue for the first months. */
import { sumPaise, toPaise } from "./money.js";
import type { EngineParams } from "./params.js";
import { buildPlan, rampShare, surplusAtShareP } from "./finance.js";
import type { DelayMonth, Plan, ProjectInput, StressDelay, StressSales } from "./types.js";

export function stressSales(input: ProjectInput, params: EngineParams, plan: Plan): StressSales {
  const drop = params.verdict.stressSalesDrop;
  const s = buildPlan(input, params, plan.capexScale, 1 - drop);
  const shortfall = plan.emiP - s.operatingProfitMonthlyP;
  return {
    salesDrop: drop,
    unitsPerDay: s.unitsPerDay,
    operatingProfitMonthlyP: s.operatingProfitMonthlyP,
    emiP: plan.emiP,
    coversEmi: s.operatingProfitMonthlyP >= plan.emiP,
    monthlyShortfallP: shortfall > 0 ? shortfall : 0,
    dscrMin: s.dscrMin,
    dscrAvg: s.dscrAvg,
  };
}

/**
 * The start is delayed by N months: no sales, but rent, electricity and the scheduled loan payment are due
 * (inside the moratorium that payment is interest only). Then the business ramps up (50%, 75%, ...) and
 * each month's surplus must cover that month's loan payment. Her cushion is the working capital the
 * loan gives her, minus the raw material she must keep for the first month of real work.
 */
export function stressDelay(input: ProjectInput, params: EngineParams, plan: Plan): StressDelay {
  const delay = params.verdict.stressDelayMonths;
  const rentP = toPaise(input.monthlyRent);
  const utilP = toPaise(input.monthlyUtilities);
  const bufferP = Math.max(0, plan.workingCapitalP - plan.variableMonthlyP);
  const months: DelayMonth[] = [];
  let cash = bufferP;
  let lowest = cash;
  let shortfallMonths = 0;
  const total = delay + plan.rampUp.length;
  for (let m = 1; m <= total; m++) {
    const loanPaymentP = plan.monthlyDebtPaymentsP[m - 1] ?? 0;
    const delayed = m <= delay;
    const salesShare = delayed ? 0 : rampShare(plan, m - delay);
    const incomeP = delayed ? 0 : surplusAtShareP(plan, salesShare);
    const costsP = delayed ? rentP + utilP : 0;
    cash += incomeP - costsP - loanPaymentP;
    if (cash < 0) shortfallMonths++;
    lowest = Math.min(lowest, cash);
    months.push({ month: m, salesShare, incomeP, costsP, loanPaymentP, cashP: cash });
  }
  const monthlyDueP = months.slice(0, delay).map((m) => m.costsP + m.loanPaymentP);
  return {
    delayMonths: delay,
    monthlyDueP,
    totalDueP: sumPaise(monthlyDueP),
    interestOnly: plan.moratoriumType === "interest_only" && plan.moratoriumMonths >= delay,
    workingCapitalP: plan.workingCapitalP,
    keptForMaterialP: plan.workingCapitalP - bufferP,
    bufferP,
    months,
    lowestCashP: lowest,
    shortfallMonths,
    canPay: shortfallMonths === 0,
    monthsOfSalesBeforeFullEmi: Math.max(0, plan.moratoriumMonths - delay),
  };
}
