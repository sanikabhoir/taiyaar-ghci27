/**
 * Engine parameters. The engine never reads files: callers build EngineParams from
 * schemes.yaml (see config/engineParams.ts) and pass them in.
 */
export interface MudraCategoryParam {
  id: string;
  minRupees: number;
  maxRupees: number;
  requiresRepeatBorrower: boolean;
}

/** How many months of each cost the project sets aside as working capital. */
export interface WorkingCapitalMonths {
  rawMaterial: number;
  fixedCosts: number;
}

export interface EngineParams {
  pmegp: {
    marginMoney: { general: { urban: number; rural: number }; special: { urban: number; rural: number } };
    ownContribution: { general: number; special: number };
    specialCategories: string[];
    maxProjectCostRupees: { manufacturing: number; service: number };
    minAge: number;
    edpMandatory: boolean;
    /** Up to this project cost the guideline does not make the training compulsory. */
    edpOptionalMaxRupees: number;
    /** Above this project cost she must have passed class 8. */
    class8AboveRupees: { manufacturing: number; service: number };
    /** Largest share of the project cost that may be working capital. */
    workingCapitalMaxShare: { manufacturing: number; service: number };
    edpShortCourseMaxRupees: number;
    excludedActivities: string[];
    /** Years the bank holds the margin money before adjusting it against the loan. */
    subsidyLockInYears: number;
  };
  mudra: {
    categories: MudraCategoryParam[];
    subsidyRate: number;
    ownContributionRate: number;
    minAge: number;
  };
  loan: {
    interestRatePa: number;
    tenureMonths: number;
    moratoriumMonths: number;
    moratoriumType: "interest_only" | "none";
  };
  ops: {
    workingDaysPerMonth: number;
    workingCapital: { default: WorkingCapitalMonths; byBusiness: Record<string, Partial<WorkingCapitalMonths>> };
    depreciationRateWdv: number;
    taxRate: number;
    /** Share of expected sales in month 1, 2, ... of a new business; 1 after the list. */
    rampUp: number[];
  };
  verdict: {
    minDscr: number;
    avgDscr: number;
    stressSalesDrop: number;
    stressDelayMonths: number;
    minViableCapexFraction: number;
    loanSearchPrecisionRupees: number;
  };
}

export interface BenchmarkRange {
  min: number;
  max: number;
}

export interface Benchmark {
  businessType: string;
  unitLabelEn: string;
  unitLabelHi: string;
  pricePerUnit: BenchmarkRange;
  rawMaterialPerUnit: BenchmarkRange;
  dailyCapacity: BenchmarkRange;
  expectedUnitsPerDay: BenchmarkRange;
  monthlyRent: BenchmarkRange;
}
