/**
 * Expected growth, read from the plan (pure, no I/O): the first months month by month, and the five
 * yearly rows. Month 1, 2, ... sell the ramp-up share of the expected amount. The derived value per month is
 * "cash left after the loan payment" = monthly surplus - that month's scheduled loan payment.
 */
import { rampShare, surplusAtShareP } from "./finance.js";
import { type Paise, toRupees } from "./money.js";
import type { Plan } from "./types.js";

export interface GrowthMonth {
  month: number;
  salesP: Paise;
  surplusP: Paise;
  loanPaymentP: Paise;
  cashAfterLoanP: Paise;
  cumulativeCashP: Paise;
}

export interface GrowthYear {
  year: number;
  salesP: Paise;
  operatingProfitP: Paise;
  netProfitP: Paise;
  debtServiceP: Paise;
  dscr: number | null;
}

export function monthlyGrowth(plan: Plan, months = 12): GrowthMonth[] {
  const out: GrowthMonth[] = [];
  let cumulative = 0;
  for (let m = 1; m <= months; m++) {
    const loanPaymentP = plan.monthlyDebtPaymentsP[m - 1] ?? 0;
    const share = rampShare(plan, m);
    const surplusP = surplusAtShareP(plan, share);
    const cashAfterLoanP = surplusP - loanPaymentP;
    cumulative += cashAfterLoanP;
    out.push({ month: m, salesP: Math.round(plan.revenueMonthlyP * share), surplusP, loanPaymentP, cashAfterLoanP, cumulativeCashP: cumulative });
  }
  return out;
}

export function yearlyGrowth(plan: Plan): GrowthYear[] {
  return plan.years.map((y) => ({
    year: y.year,
    salesP: y.revenueP,
    operatingProfitP: y.operatingProfitP,
    netProfitP: y.netProfitP,
    debtServiceP: y.interestP + y.principalP,
    dscr: y.dscr,
  }));
}

/** Rupee view for the API and charts (display rounding only). */
export function growthInRupees(plan: Plan, months = 12) {
  return {
    monthly: monthlyGrowth(plan, months).map((m) => ({
      month: m.month,
      sales: toRupees(m.salesP),
      surplus: toRupees(m.surplusP),
      loanPayment: toRupees(m.loanPaymentP),
      cashAfterLoan: toRupees(m.cashAfterLoanP),
      cumulativeCash: toRupees(m.cumulativeCashP),
    })),
    yearly: yearlyGrowth(plan).map((y) => ({
      year: y.year,
      sales: toRupees(y.salesP),
      operatingProfit: toRupees(y.operatingProfitP),
      netProfit: toRupees(y.netProfitP),
      debtService: toRupees(y.debtServiceP),
      dscr: y.dscr,
    })),
  };
}
