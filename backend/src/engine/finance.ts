/** Core project arithmetic. Pure functions; all money in integer paise. */
import { applyRate, type Paise, round1, round2, sumPaise, toPaise } from "./money.js";
import type { EngineParams } from "./params.js";
import type { MeansOfFinance, Plan, ProjectInput, YearRow } from "./types.js";

/** Standard reducing-balance EMI. Returns integer paise. */
export function emi(principalP: Paise, ratePa: number, months: number): Paise {
  if (principalP <= 0 || months <= 0) return 0;
  const r = ratePa / 12;
  // zero, or so small that the formula below would round a paisa below the zero-rate answer
  if (r < 1e-12) return Math.round(principalP / months);
  // P r / (1 - (1+r)^-n), written with expm1/log1p so tiny rates do not lose precision.
  return Math.round((principalP * r) / -Math.expm1(-months * Math.log1p(r)));
}

export interface ScheduleRow {
  month: number;
  interestP: Paise;
  principalP: Paise;
  paymentP: Paise;
  balanceP: Paise;
}

/**
 * Month-by-month repayment schedule. During an interest_only moratorium only interest is
 * paid; then a level EMI over the remaining months; the last instalment clears the balance.
 */
export function schedule(
  principalP: Paise,
  ratePa: number,
  tenureMonths: number,
  moratoriumMonths: number,
  moratoriumType: "interest_only" | "none",
): { rows: ScheduleRow[]; emiP: Paise; moratoriumPaymentP: Paise } {
  const r = ratePa / 12;
  const mor = moratoriumType === "none" ? 0 : Math.min(moratoriumMonths, tenureMonths - 1);
  const emiP = emi(principalP, ratePa, tenureMonths - mor);
  const rows: ScheduleRow[] = [];
  let bal = principalP;
  for (let m = 1; m <= tenureMonths; m++) {
    const interestP = Math.round(bal * r);
    let principalPart = 0;
    if (m > mor) principalPart = m === tenureMonths ? bal : Math.min(bal, emiP - interestP);
    bal -= principalPart;
    rows.push({ month: m, interestP, principalP: principalPart, paymentP: interestP + principalPart, balanceP: bal });
  }
  return { rows, emiP, moratoriumPaymentP: mor > 0 && rows.length ? rows[0].interestP : 0 };
}

export function isSpecialCategory(input: ProjectInput, params: EngineParams): boolean {
  const tags = new Set<string>(input.otherSpecialCategories);
  if (input.gender === "female") tags.add("women");
  if (input.socialCategory !== "general") tags.add(input.socialCategory);
  return params.pmegp.specialCategories.some((c) => tags.has(c));
}

export function meansOfFinance(projectCostP: Paise, input: ProjectInput, params: EngineParams): MeansOfFinance {
  const special = isSpecialCategory(input, params);
  let ownRate: number;
  let subsidyRate: number;
  if (input.scheme === "pmegp") {
    const group = special ? "special" : "general";
    ownRate = params.pmegp.ownContribution[group];
    subsidyRate = params.pmegp.marginMoney[group][input.area];
  } else {
    ownRate = params.mudra.ownContributionRate;
    subsidyRate = params.mudra.subsidyRate;
  }
  const ownContributionP = applyRate(projectCostP, ownRate);
  const subsidyP = applyRate(projectCostP, subsidyRate);
  // The bank finances everything after her own contribution (PMEGP: 95% special, 90% general). The margin
  // money is held by the bank and adjusted against the loan only after the lock-in, so the EMI and the
  // DSCR are on the full loan; the effective loan after that adjustment is for information only.
  const loanP = projectCostP - ownContributionP;
  return {
    projectCostP,
    ownContributionP,
    subsidyP,
    loanP,
    effectiveLoanAfterSubsidyP: loanP - subsidyP,
    subsidyLockInYears: subsidyP > 0 ? params.pmegp.subsidyLockInYears : 0,
    ownContributionRate: ownRate,
    subsidyRate,
    specialCategory: special,
  };
}

export function mudraCategory(loanP: Paise, params: EngineParams): string | null {
  // the categories join up ("above 50,000 and up to 5 lakh"), so ₹50,000.40 is already the next one
  return params.mudra.categories.find((c) => loanP <= toPaise(c.maxRupees))?.id ?? null;
}

/** PMEGP: working capital may be at most `maxShare` of the project cost. With the same equipment, that allows capex x share / (1 - share). */
export function pmegpWorkingCapitalLimit(input: ProjectInput, params: EngineParams, capexP: Paise, workingCapitalP: Paise): { maxShare: number; overP: Paise } {
  const maxShare = params.pmegp.workingCapitalMaxShare[input.sector];
  const allowedP = Math.floor((capexP * maxShare) / (1 - maxShare));
  return { maxShare, overP: Math.max(0, workingCapitalP - allowedP) };
}

/** Share of expected sales in month m (1-based) of a new business. */
export const rampShare = (plan: Pick<Plan, "rampUp">, m: number) => plan.rampUp[m - 1] ?? 1;

/** Surplus in a month when the business sells `share` of the expected amount (fixed costs stay the same). */
export const surplusAtShareP = (plan: Plan, share: number): Paise =>
  Math.round(plan.revenueMonthlyP * share) - Math.round(plan.variableMonthlyP * share) - plan.fixedMonthlyP - plan.drawingsMonthlyP;

export function resolvedAssumptions(input: ProjectInput, params: EngineParams) {
  const a = input.assumptions ?? {};
  return {
    interestRatePa: a.interestRatePa ?? params.loan.interestRatePa,
    tenureMonths: a.tenureMonths ?? params.loan.tenureMonths,
    moratoriumMonths: a.moratoriumMonths ?? params.loan.moratoriumMonths,
    moratoriumType: a.moratoriumType ?? params.loan.moratoriumType,
    workingDaysPerMonth: a.workingDaysPerMonth ?? params.ops.workingDaysPerMonth,
    workingCapitalMonths:
      a.workingCapitalMonths !== undefined
        ? { rawMaterial: a.workingCapitalMonths, fixedCosts: a.workingCapitalMonths }
        : { ...params.ops.workingCapital.default, ...params.ops.workingCapital.byBusiness[input.businessType] },
  };
}

/**
 * Builds the full plan for the project scaled by `capexScale` (1 = as asked).
 * Daily capacity scales with capex (fewer machines, less capacity). Units sold are capped at
 * capacity. `salesFactor` (<1 in stress tests) changes realised sales only; the financing stays
 * as planned.
 */
export function buildPlan(input: ProjectInput, params: EngineParams, capexScale = 1, salesFactor = 1): Plan {
  const a = resolvedAssumptions(input, params);
  const wd = a.workingDaysPerMonth;

  const capexItems = input.capexItems.map((i) => ({
    name: i.name,
    kind: i.kind,
    amountP: Math.round(toPaise(i.amount) * capexScale),
  }));
  const capexP = sumPaise(capexItems.map((i) => i.amountP));
  const capacityPerDay = input.dailyCapacity * capexScale;
  const plannedUnits = Math.min(input.expectedUnitsPerDay, capacityPerDay);
  const unitsPerDay = plannedUnits * salesFactor;

  const priceP = toPaise(input.pricePerUnit);
  const rawP = toPaise(input.rawMaterialPerUnit);
  const rentP = toPaise(input.monthlyRent);
  const wagesP = toPaise(input.monthlyWages);
  const utilP = toPaise(input.monthlyUtilities);
  const otherP = toPaise(input.monthlyOtherFixed);
  const fixedMonthlyP = rentP + wagesP + utilP + otherP;
  const drawingsMonthlyP = toPaise(input.monthlyHouseholdDrawings);

  // Working capital: months of raw material (at planned sales) + months of fixed costs, from config.
  const plannedRawMonthlyP = Math.round(rawP * plannedUnits * wd);
  const workingCapitalP = Math.round(a.workingCapitalMonths.rawMaterial * plannedRawMonthlyP) + Math.round(a.workingCapitalMonths.fixedCosts * fixedMonthlyP);
  const projectCostP = capexP + workingCapitalP;
  const means = meansOfFinance(projectCostP, input, params);

  const sched = schedule(means.loanP, a.interestRatePa, a.tenureMonths, a.moratoriumMonths, a.moratoriumType);

  const revenueMonthlyP = Math.round(priceP * unitsPerDay * wd);
  const variableMonthlyP = Math.round(rawP * unitsPerDay * wd);
  const operatingProfitMonthlyP = revenueMonthlyP - variableMonthlyP - fixedMonthlyP - drawingsMonthlyP;
  const contributionPerUnitP = priceP - rawP;

  // Yearly projections over the tenure.
  // A new business sells less at first: month m sells rampUp[m-1] of the expected amount (1 after the list).
  const rampUp = params.ops.rampUp;
  const share = (m: number) => rampUp[m - 1] ?? 1;
  const monthRevenueP = (m: number) => Math.round(revenueMonthlyP * share(m));
  const monthVariableP = (m: number) => Math.round(variableMonthlyP * share(m));

  const nYears = Math.ceil(a.tenureMonths / 12);
  const years: YearRow[] = [];
  let bookValueP = capexP;
  for (let y = 1; y <= nYears; y++) {
    const rows = sched.rows.slice((y - 1) * 12, y * 12);
    const interestP = sumPaise(rows.map((r) => r.interestP));
    const principalP = sumPaise(rows.map((r) => r.principalP));
    const depreciationP = applyRate(bookValueP, params.ops.depreciationRateWdv);
    bookValueP -= depreciationP;
    const months = Array.from({ length: 12 }, (_, i) => (y - 1) * 12 + i + 1);
    const revenueP = sumPaise(months.map(monthRevenueP));
    const variableCostP = sumPaise(months.map(monthVariableP));
    const operatingProfitP = revenueP - variableCostP - (fixedMonthlyP + drawingsMonthlyP) * 12;
    const pbtP = operatingProfitP - interestP - depreciationP;
    const taxP = pbtP > 0 ? applyRate(pbtP, params.ops.taxRate) : 0;
    const netProfitP = pbtP - taxP;
    const debtServiceP = principalP + interestP;
    years.push({
      year: y,
      revenueP,
      variableCostP,
      fixedCostP: fixedMonthlyP * 12,
      drawingsP: drawingsMonthlyP * 12,
      operatingProfitP,
      depreciationP,
      interestP,
      principalP,
      taxP,
      netProfitP,
      dscr: debtServiceP > 0 ? round2((netProfitP + depreciationP + interestP) / debtServiceP) : null,
    });
  }
  const ratios = years.map((y) => y.dscr).filter((d): d is number => d !== null);
  const dscrMin = ratios.length ? Math.min(...ratios) : null;
  const dscrAvg = ratios.length ? round2(ratios.reduce((s, d) => s + d, 0) / ratios.length) : null;

  const perDay = (amountP: Paise) => (contributionPerUnitP > 0 ? round1(amountP / (contributionPerUnitP * wd)) : null);

  return {
    capexScale,
    capexP,
    capexItems,
    workingCapitalP,
    workingCapitalMonths: a.workingCapitalMonths,
    means,
    mudraCategory: input.scheme === "mudra" ? mudraCategory(means.loanP, params) : null,
    workingCapitalLimit: input.scheme === "pmegp" ? pmegpWorkingCapitalLimit(input, params, capexP, workingCapitalP) : null,
    interestRatePa: a.interestRatePa,
    tenureMonths: a.tenureMonths,
    moratoriumMonths: a.moratoriumType === "none" ? 0 : a.moratoriumMonths,
    moratoriumType: a.moratoriumType,
    workingDaysPerMonth: wd,
    rampUp: [...rampUp],
    emiP: sched.emiP,
    moratoriumPaymentP: sched.moratoriumPaymentP,
    monthlyDebtPaymentsP: sched.rows.map((r) => r.paymentP),
    capacityPerDay: round1(capacityPerDay),
    unitsPerDay: round1(unitsPerDay),
    salesFactor,
    priceP,
    rawMaterialPerUnitP: rawP,
    contributionPerUnitP,
    revenueMonthlyP,
    variableMonthlyP,
    fixedMonthlyP,
    drawingsMonthlyP,
    operatingProfitMonthlyP,
    years,
    dscrMin,
    dscrAvg,
    breakEvenUnitsPerDay: perDay(fixedMonthlyP + drawingsMonthlyP),
    unitsForCostsAndEmiPerDay: perDay(fixedMonthlyP + drawingsMonthlyP + sched.emiP),
    unitsNeededPerDay: contributionPerUnitP > 0 ? Math.ceil((fixedMonthlyP + drawingsMonthlyP + sched.emiP) / (contributionPerUnitP * wd)) : null,
  };
}
