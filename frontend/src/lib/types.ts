/** Shapes of the API responses the pages use. */
export type Bi = { hi: string; en: string };
export type Verdict = "READY" | "READY_WITH_SMALLER_LOAN" | "NOT_YET";

export interface Reason {
  code: string;
  textEn: string;
  textHi: string;
  fixEn: string;
  fixHi: string;
}
export interface EligibilityCheck {
  id: string;
  passed: boolean;
  messageEn: string;
  messageHi: string;
}
export interface Facts {
  name: string;
  scheme: string;
  schemeHi: string;
  business: Bi;
  verdict: Verdict;
  planChoice: "full" | "suggested";
  mudraCategory: string | null;
  projectCost: number;
  capex: number;
  workingCapital: number;
  workingCapitalPct: number;
  /** A large part of the project: check it with the bank. */
  workingCapitalHigh: boolean;
  /** PMEGP's limit (percent) and the rupees above it; null for Mudra. */
  workingCapitalMaxPct?: number | null;
  workingCapitalOver?: number;
  ownContribution: number;
  subsidy: number;
  /** What the bank lends (project cost minus her share). */
  loan: number;
  /** Information only: the loan after the bank adjusts the subsidy (after the lock-in). */
  effectiveLoan: number;
  subsidyLockInYears: number;
  fullLoan: number;
  emi: number;
  tenureMonths: number;
  moratoriumMonths: number;
  interestPct: number;
  unitsPerDay: number;
  breakEvenUnitsPerDay: number | null;
  unitsForCostsAndEmiPerDay: number | null;
  /** Whole units a day for costs + instalment (rounded up). */
  unitsNeededPerDay: number | null;
  moratoriumPayment: number;
  monthlySurplus: number;
  instalmentComfort: "short" | "comfortable" | "tight";
  dscrMin: number | null;
  dscrAvg: number | null;
  salesDropPct: number;
  stressCoversEmi: boolean;
  stressShortfall: number;
  delayMonths: number;
  delayCanPay: boolean;
  delayInterestOnly: boolean;
  delayDue: number;
  delayKeptForMaterial: number;
  delayBuffer: number;
  /** "Ready, with one risk": shown with the verdict. */
  risks: Reason[];
  eligibilityFailed: EligibilityCheck[];
  reasons: Reason[];
}
export interface ProjectView {
  lang: "hi" | "en";
  verdict: Verdict;
  plan: "full" | "suggested";
  isSample: boolean;
  facts: Facts;
  explanation: string;
  explanationFallback: boolean;
  capexItems: Array<{ name: string; labelHi?: string; amount: number; kind: string }>;
  /** Plural unit noun ("garments"), and singular ("garment"). */
  unit: Bi;
  unitOne: Bi;
  rampUp?: number[];
  hasSuggested: boolean;
  result: { full: { eligibility: EligibilityCheck[] }; suggested: { eligibility: EligibilityCheck[] } | null };
}
export interface ChatReply {
  text: string;
  field: string | null;
  kind: "question" | "readback" | "clarify" | "choice" | "form" | "done";
  expects: "answer" | "yesno" | "choice" | "none";
  /** Registration-form input for this question (id "f-" + this). */
  formField?: string;
}
export interface Finding {
  type: string;
  severity: "risk" | "warn" | "info";
  messageHi: string;
  messageEn: string;
}
export interface Comparison {
  status: "ok" | "mismatch" | "unreadable";
  findings: Finding[];
  /** One row per planned item (paise). */
  matches: Array<{ planItem: string; planItemHi: string; quoteLine: string | null; planP: number; quoteP: number | null; source?: string | null }>;
  planTotalP: number;
}
