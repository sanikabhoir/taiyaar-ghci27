/**
 * Weekly check-in maths (pure, no I/O). Compares her weekly sales with the plan, projects the month
 * from the last few weeks, and checks that projected profit covers the full EMI.
 */
import { applyRate, type Paise, round1, round2 } from "./money.js";
import { rampShare } from "./finance.js";
import type { Plan } from "./types.js";

export interface CheckinParams {
  aboveMinSalesRatio: number;
  onTrackMinSalesRatio: number;
  watchMinSalesRatio: number;
  onTrackMinEmiCoverage: number;
  watchMinEmiCoverage: number;
  rollingWeeks: number;
}

export interface WeekInput {
  week: number;
  unitsSold: number;
  daysWorked: number;
  problem: string;
}

export type CheckinStatus = "above_plan" | "on_track" | "watch" | "at_risk";

export interface WeekResult {
  week: number;
  unitsSold: number;
  daysWorked: number;
  /** This week's plan, in the same unit as unitsSold: planned units per day x days worked this week. */
  expectedUnits: number;
  /** This week alone, as a share of its plan. */
  salesRatio: number;
  /** Weeks in the rolling window (the last `rollingWeeks`, or fewer at the start). */
  windowWeeks: number;
  windowUnits: number;
  windowPlanUnits: number;
  rollingAvgUnits: number;
  /** Sold / planned over the rolling window: the status is based on this. */
  rollingRatio: number;
  rollingPercent: number;
  /** First month with the full planned sales (3), while this week is before it; otherwise null. */
  fullSalesFromMonth: number | null;
  /** A normal month at this pace (sales grown as planned), from the rolling weekly average, never from a single week. */
  projectedMonthlyProfitP: Paise;
  emiP: Paise;
  emiCoverage: number | null;
  status: CheckinStatus;
  flags: Array<"sales_low" | "emi_cover_low" | "this_week_low">;
}

/** Weeks 1-4 are month 1, weeks 5-8 month 2, ... */
export const monthOfWeek = (week: number) => Math.ceil(week / 4);

/** Planned units a day in a week: the first months count less (the plan's ramp-up), like everywhere else in the plan. */
export const planPerDayInWeek = (plan: Plan, week: number): number => round1(plan.unitsPerDay * rampShare(plan, monthOfWeek(week)));

/** The plan for one week, in units: that week's planned units per day x the days she worked. */
export function weeklyPlanUnits(plan: Plan, daysWorked: number, week: number): number {
  return round1(planPerDayInWeek(plan, week) * daysWorked);
}

/**
 * Status rules (thresholds from config), on the rolling window:
 *  - At risk: sold below 70% of plan, or the projected monthly surplus does not cover the EMI.
 *  - Watch:   70-90% of plan, or the EMI is covered but the margin is thin, or this week alone was very
 *             low (an early warning; one week never makes it "at risk").
 *  - Above plan: at least 110% of plan.  On track: otherwise (90-110%).
 */
export function evaluateWeek(plan: Plan, history: WeekInput[], week: number, params: CheckinParams): WeekResult {
  const upto = history.filter((h) => h.week <= week).sort((a, b) => a.week - b.week);
  const current = upto.find((h) => h.week === week);
  if (!current) throw new Error(`no check-in for week ${week}`);
  const window = upto.slice(-params.rollingWeeks);
  const expected = weeklyPlanUnits(plan, current.daysWorked, week);
  const windowUnits = window.reduce((s, h) => s + h.unitsSold, 0);
  const windowPlan = round1(window.reduce((s, h) => s + weeklyPlanUnits(plan, h.daysWorked, h.week), 0));
  const avgUnits = windowUnits / window.length;
  // One rule with the plan: sales per day worked (rolling window) x working days per month (config).
  // A day in the first months counts as its ramp-up share, so the estimate is for a normal month: the
  // instalment is compared with what she keeps once sales have grown as planned.
  const windowDays = window.reduce((s, h) => s + h.daysWorked * rampShare(plan, monthOfWeek(h.week)), 0);
  const perDay = windowDays > 0 ? windowUnits / windowDays : 0;
  const profitP = applyRate(plan.contributionPerUnitP, perDay * plan.workingDaysPerMonth) - plan.fixedMonthlyP - plan.drawingsMonthlyP;
  const coverage = plan.emiP > 0 ? round2(profitP / plan.emiP) : null;
  const rollingRatio = windowPlan > 0 ? round2(windowUnits / windowPlan) : 0;
  const thisWeek = expected > 0 ? round2(current.unitsSold / expected) : 0;

  const flags: WeekResult["flags"] = [];
  if (rollingRatio < params.onTrackMinSalesRatio) flags.push("sales_low");
  if (coverage !== null && coverage < params.onTrackMinEmiCoverage) flags.push("emi_cover_low");
  if (expected > 0 && thisWeek < params.watchMinSalesRatio && rollingRatio >= params.watchMinSalesRatio) flags.push("this_week_low");

  let status: CheckinStatus;
  if (rollingRatio < params.watchMinSalesRatio || (coverage !== null && coverage < params.watchMinEmiCoverage)) status = "at_risk";
  else if (flags.length) status = "watch";
  else if (rollingRatio >= params.aboveMinSalesRatio) status = "above_plan";
  else status = "on_track";

  return {
    week,
    unitsSold: current.unitsSold,
    daysWorked: current.daysWorked,
    expectedUnits: expected,
    salesRatio: thisWeek,
    windowWeeks: window.length,
    windowUnits,
    windowPlanUnits: windowPlan,
    rollingAvgUnits: round1(avgUnits),
    rollingRatio,
    rollingPercent: Math.round(rollingRatio * 100),
    fullSalesFromMonth: rampShare(plan, monthOfWeek(week)) < 1 ? plan.rampUp.length + 1 : null,
    projectedMonthlyProfitP: profitP,
    emiP: plan.emiP,
    emiCoverage: coverage,
    status,
    flags,
  };
}
