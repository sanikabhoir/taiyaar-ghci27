/** Builds EngineParams from schemes.yaml (the single source of scheme values). */
import type { CheckinParams } from "../engine/checkin.js";
import type { EngineParams } from "../engine/params.js";
import { getConfig, type SchemeConfig } from "./schemes.js";

export function paramsFromConfig(cfg: SchemeConfig = getConfig()): EngineParams {
  const v = <T = number>(p: string) => cfg.v<T>(p);
  const cats = ["shishu", "kishore", "tarun", "tarun_plus"].map((id) => ({
    id,
    minRupees: v(`mudra.categories.${id}.min_loan`),
    maxRupees: v(`mudra.categories.${id}.max_loan`),
    requiresRepeatBorrower:
      id === "tarun_plus" ? v<boolean>("mudra.categories.tarun_plus.requires_repeat_borrower") : false,
  }));
  return {
    pmegp: {
      marginMoney: {
        general: { urban: v("pmegp.margin_money_rate.general.urban"), rural: v("pmegp.margin_money_rate.general.rural") },
        special: { urban: v("pmegp.margin_money_rate.special.urban"), rural: v("pmegp.margin_money_rate.special.rural") },
      },
      ownContribution: {
        general: v("pmegp.own_contribution_rate.general"),
        special: v("pmegp.own_contribution_rate.special"),
      },
      specialCategories: v<string[]>("pmegp.special_categories"),
      maxProjectCostRupees: {
        manufacturing: v("pmegp.max_project_cost.manufacturing"),
        service: v("pmegp.max_project_cost.service"),
      },
      minAge: v("pmegp.min_age"),
      edpMandatory: v<boolean>("pmegp.edp_training.mandatory"),
      edpOptionalMaxRupees: v("pmegp.edp_training.optional_max_project_cost"),
      class8AboveRupees: { manufacturing: v("pmegp.class8_above_project_cost.manufacturing"), service: v("pmegp.class8_above_project_cost.service") },
      workingCapitalMaxShare: { manufacturing: v("pmegp.working_capital_max_share.manufacturing"), service: v("pmegp.working_capital_max_share.service") },
      edpShortCourseMaxRupees: v("pmegp.edp_training.short_course_max_project_cost"),
      excludedActivities: [...v<string[]>("pmegp.excluded_activities"), ...v<string[]>("pmegp.excluded_activities_hi")],
      subsidyLockInYears: v("pmegp.subsidy_lock_in_years"),
    },
    mudra: {
      categories: cats,
      subsidyRate: v("mudra.subsidy_rate"),
      ownContributionRate: v("mudra.own_contribution_rate"),
      minAge: v("mudra.min_age"),
    },
    loan: {
      interestRatePa: v("loan_defaults.interest_rate_pa"),
      tenureMonths: v("loan_defaults.tenure_months"),
      moratoriumMonths: v("loan_defaults.moratorium_months"),
      moratoriumType: v<"interest_only" | "none">("loan_defaults.moratorium_type"),
    },
    ops: {
      workingDaysPerMonth: v("operations_defaults.working_days_per_month"),
      workingCapital: workingCapitalFromConfig(cfg),
      depreciationRateWdv: v("operations_defaults.depreciation_rate_wdv"),
      taxRate: v("operations_defaults.tax_rate"),
      rampUp: v<number[]>("operations_defaults.ramp_up"),
    },
    verdict: {
      minDscr: v("verdict_thresholds.min_dscr"),
      avgDscr: v("verdict_thresholds.avg_dscr"),
      stressSalesDrop: v("verdict_thresholds.stress_sales_drop"),
      stressDelayMonths: v("verdict_thresholds.stress_delay_months"),
      minViableCapexFraction: v("verdict_thresholds.min_viable_capex_fraction"),
      loanSearchPrecisionRupees: v("verdict_thresholds.loan_search_precision"),
    },
  };
}

/** Months of working capital: the default, and what a business type sets differently. */
function workingCapitalFromConfig(cfg: SchemeConfig): EngineParams["ops"]["workingCapital"] {
  type Raw = { raw_material?: number; fixed_costs?: number };
  const months = (r: Raw) => ({ ...(r.raw_material === undefined ? {} : { rawMaterial: r.raw_material }), ...(r.fixed_costs === undefined ? {} : { fixedCosts: r.fixed_costs }) });
  const base = cfg.v<Required<Raw>>("operations_defaults.working_capital_months");
  const own = cfg.v<Record<string, Raw>>("operations_defaults.working_capital_by_business");
  return { default: { rawMaterial: base.raw_material, fixedCosts: base.fixed_costs }, byBusiness: Object.fromEntries(Object.entries(own).map(([k, r]) => [k, months(r)])) };
}

export function checkinParamsFromConfig(cfg: SchemeConfig = getConfig()): CheckinParams {
  const v = (p: string) => cfg.v<number>(`checkin_thresholds.${p}`);
  return {
    aboveMinSalesRatio: v("above_plan_min_sales_ratio"),
    onTrackMinSalesRatio: v("on_track_min_sales_ratio"),
    watchMinSalesRatio: v("watch_min_sales_ratio"),
    onTrackMinEmiCoverage: v("on_track_min_emi_coverage"),
    watchMinEmiCoverage: v("watch_min_emi_coverage"),
    rollingWeeks: v("rolling_weeks"),
  };
}
