/** Engine input/output types. Input amounts are rupees (validated by Zod); outputs are paise. */
import { z } from "zod";
import type { Paise } from "./money.js";

export const BUSINESS_TYPES = ["tailoring", "snacks", "beauty_parlour"] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];
export const SCHEMES = ["pmegp", "mudra"] as const;
export type Scheme = (typeof SCHEMES)[number];

export const CapexItemSchema = z.object({
  /** English name (used in the bank's English PDF and to match quotation lines). */
  name: z.string().min(1),
  /** Hindi display name, when known (standard items). Extra items keep the name she typed. */
  labelHi: z.string().optional(),
  amount: z.number().nonnegative(),
  kind: z.enum(["machine", "equipment", "furniture", "installation", "other"]).default("machine"),
});
export type CapexItem = z.infer<typeof CapexItemSchema>;

export const AssumptionsSchema = z
  .object({
    interestRatePa: z.number().min(0).max(0.5),
    tenureMonths: z.number().int().min(6).max(180),
    moratoriumMonths: z.number().int().min(0).max(36),
    moratoriumType: z.enum(["interest_only", "none"]),
    workingDaysPerMonth: z.number().int().min(1).max(31),
    workingCapitalMonths: z.number().min(0).max(12),
  })
  .partial();
export type Assumptions = z.infer<typeof AssumptionsSchema>;

export const ProjectInputSchema = z.object({
  scheme: z.enum(SCHEMES),
  businessType: z.enum(BUSINESS_TYPES),
  sector: z.enum(["manufacturing", "service"]),
  activity: z.string().default(""),
  area: z.enum(["urban", "rural"]),
  age: z.number().int().min(0).max(120),
  gender: z.enum(["female", "male", "other"]),
  socialCategory: z.enum(["general", "sc", "st", "obc", "minority"]).default("general"),
  otherSpecialCategories: z.array(z.enum(["ex_servicemen", "pwd", "ner", "hill_border"])).default([]),
  isRepeatBorrower: z.boolean().default(false),
  /** Passed class 8 or more; null when she did not say. PMEGP asks for it only for larger projects. */
  passedClass8: z.boolean().nullable().default(null),
  capexItems: z.array(CapexItemSchema).min(1),
  pricePerUnit: z.number().positive(),
  rawMaterialPerUnit: z.number().nonnegative(),
  expectedUnitsPerDay: z.number().nonnegative(),
  dailyCapacity: z.number().positive(),
  monthlyRent: z.number().nonnegative().default(0),
  monthlyWages: z.number().nonnegative().default(0),
  monthlyUtilities: z.number().nonnegative().default(0),
  monthlyOtherFixed: z.number().nonnegative().default(0),
  /** Money she takes home each month for the household; counted before the EMI. */
  monthlyHouseholdDrawings: z.number().nonnegative().default(0),
  assumptions: AssumptionsSchema.default({}),
});
export type ProjectInput = z.infer<typeof ProjectInputSchema>;
export type ProjectInputRaw = z.input<typeof ProjectInputSchema>;

export type Verdict = "READY" | "READY_WITH_SMALLER_LOAN" | "NOT_YET";

export interface MeansOfFinance {
  projectCostP: Paise;
  ownContributionP: Paise;
  subsidyP: Paise;
  /** What the bank lends: project cost minus her own contribution. EMI and DSCR are on this. */
  loanP: Paise;
  /** Information only: the loan after the bank adjusts the subsidy against it (after the lock-in). */
  effectiveLoanAfterSubsidyP: Paise;
  /** Years the bank holds the subsidy before adjusting it (0 when there is no subsidy). */
  subsidyLockInYears: number;
  ownContributionRate: number;
  subsidyRate: number;
  specialCategory: boolean;
}

export interface YearRow {
  year: number;
  revenueP: Paise;
  variableCostP: Paise;
  fixedCostP: Paise;
  drawingsP: Paise;
  operatingProfitP: Paise;
  depreciationP: Paise;
  interestP: Paise;
  principalP: Paise;
  taxP: Paise;
  netProfitP: Paise;
  /** null when no debt is due that year. */
  dscr: number | null;
}

export interface Plan {
  capexScale: number;
  capexP: Paise;
  capexItems: Array<{ name: string; kind: string; amountP: Paise }>;
  workingCapitalP: Paise;
  /** Months of raw material and of fixed costs in the working capital. */
  workingCapitalMonths: { rawMaterial: number; fixedCosts: number };
  means: MeansOfFinance;
  mudraCategory: string | null;
  /** PMEGP only: the largest share of working capital, and how much of it is above that (0 = within the limit). */
  workingCapitalLimit: { maxShare: number; overP: Paise } | null;
  interestRatePa: number;
  tenureMonths: number;
  moratoriumMonths: number;
  moratoriumType: "interest_only" | "none";
  workingDaysPerMonth: number;
  /** Share of expected sales in month 1, 2, ... (1 after the list). */
  rampUp: number[];
  emiP: Paise;
  moratoriumPaymentP: Paise;
  monthlyDebtPaymentsP: Paise[];
  capacityPerDay: number;
  unitsPerDay: number;
  salesFactor: number;
  priceP: Paise;
  rawMaterialPerUnitP: Paise;
  contributionPerUnitP: Paise;
  revenueMonthlyP: Paise;
  variableMonthlyP: Paise;
  fixedMonthlyP: Paise;
  drawingsMonthlyP: Paise;
  /** Surplus before loan payments = revenue - raw material - fixed costs - household drawings. */
  operatingProfitMonthlyP: Paise;
  years: YearRow[];
  dscrMin: number | null;
  dscrAvg: number | null;
  breakEvenUnitsPerDay: number | null;
  unitsForCostsAndEmiPerDay: number | null;
  /** Whole units a day needed to cover costs and the full instalment (rounded up). */
  unitsNeededPerDay: number | null;
}

export interface EligibilityCheck {
  id: string;
  kind: "person" | "size";
  passed: boolean;
  messageEn: string;
  messageHi: string;
}

export interface StressSales {
  salesDrop: number;
  unitsPerDay: number;
  operatingProfitMonthlyP: Paise;
  emiP: Paise;
  coversEmi: boolean;
  monthlyShortfallP: Paise;
  dscrMin: number | null;
  dscrAvg: number | null;
}

export interface DelayMonth {
  month: number;
  /** 0 while the start is delayed, then the ramp-up share. */
  salesShare: number;
  /** Surplus from sales (0 while delayed; rent and electricity are counted in `costsP`). */
  incomeP: Paise;
  /** Rent + electricity while delayed; nothing extra after (they are inside the surplus). */
  costsP: Paise;
  loanPaymentP: Paise;
  cashP: Paise;
}

export interface StressDelay {
  delayMonths: number;
  /** What is due in each delayed month: rent + electricity + that month's scheduled loan payment. */
  monthlyDueP: Paise[];
  totalDueP: Paise;
  /** True when every delayed month is inside the moratorium (interest only). */
  interestOnly: boolean;
  /** Working money she has: working capital minus the raw material for the first month of real work. */
  /** All the working capital in the plan ... */
  workingCapitalP: Paise;
  /** ... minus this, kept for the raw material of the first real month ... */
  keptForMaterialP: Paise;
  /** ... is what is left for a late start. */
  bufferP: Paise;
  months: DelayMonth[];
  lowestCashP: Paise;
  shortfallMonths: number;
  canPay: boolean;
  monthsOfSalesBeforeFullEmi: number;
}

export interface Reason {
  code: string;
  rank: number;
  textEn: string;
  textHi: string;
  fixEn: string;
  fixHi: string;
}

export interface BenchmarkFlag {
  field: string;
  value: number;
  min: number;
  max: number;
  messageEn: string;
  messageHi: string;
}

export interface Evaluation {
  plan: Plan;
  stressSales: StressSales;
  stressDelay: StressDelay;
  eligibility: EligibilityCheck[];
  checks: { minDscr: boolean; avgDscr: boolean; stressCoversEmi: boolean; eligibility: boolean };
  passes: boolean;
  /** Stress results that do not stop the loan but must be shown with the verdict ("ready, with one risk"). */
  risks: Reason[];
}

export interface ProjectResult {
  verdict: Verdict;
  /** The validated input the engine used (part of the engine JSON). */
  input: ProjectInput;
  full: Evaluation;
  /** Present when verdict is READY_WITH_SMALLER_LOAN. */
  suggested: (Evaluation & { boundaryFailLoanP: Paise; boundaryFailScale: number }) | null;
  /** Evaluation at the minimum viable project size, when it was tried. */
  minimum: Evaluation | null;
  reasons: Reason[];
  benchmarkFlags: BenchmarkFlag[];
  edpTraining: { required: boolean; course: "short" | "long" } | null;
  salesCappedAtCapacity: boolean;
}
