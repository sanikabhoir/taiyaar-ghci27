/** Weekly check-ins: inputs are stored; status comes from the engine; one fix from the rule-based list. */
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { unitFor, type UnitWords, unitWords } from "../config/data.js";
import { checkinParamsFromConfig } from "../config/engineParams.js";
import type { ProjectFileDoc } from "../db/repositories.js";
import type { BusinessType } from "../engine/types.js";
import { type CheckinStatus, evaluateWeek, type WeekInput, type WeekResult, weeklyPlanUnits } from "../engine/checkin.js";
import { groupIndian, toRupees } from "../engine/money.js";
import { engineNumbers } from "../engine/numbers.js";
import { generateChecked } from "../llm/checked.js";
import { registerMock } from "../llm/mock.js";
import type { LLMProvider } from "../llm/types.js";
import { chosenEvaluation } from "../outputs/facts.js";
import { getSettings } from "../settings.js";
import type { Lang } from "../lib/lang.js";

export const MAX_WEEKS = 13; // about 90 days
export interface Fix {
  id: string;
  kind: "growth" | "fix" | "bank";
  status: CheckinStatus[];
  /** Only for "watch": the problem this fix is for ("none" = general). */
  problem?: string;
  /** Only these kinds of business; missing = any. */
  business?: BusinessType[];
  hi: string;
  en: string;
}
interface FixesFile {
  problems: Array<{ id: string; hi: string; en: string }>;
  fixes: Fix[];
}
interface SeriesFile {
  weeks: Array<{ week: number; sales_ratio: number; days_worked: number; problem: string }>;
}

const readYaml = <T>(...p: string[]) => YAML.parse(fs.readFileSync(path.join(getSettings().dataDir, "checkins", ...p), "utf8")) as T;
export const loadFixes = () => readYaml<FixesFile>("fixes.yaml");
export const loadDemoSeries = () => readYaml<SeriesFile>("demo_series.yaml").weeks;
export const PROBLEM_IDS = () => loadFixes().problems.map((p) => p.id);

export interface PreviousAdvice {
  status: CheckinStatus;
  problem: string;
  fixId: string;
}

const SAME_AS_LAST = { hi: "पिछले हफ़्ते वाली सलाह ही: ", en: "Same advice as last week: " } as const;

/**
 * One suggestion for the status, the problem she picked and her kind of business. Growth tips when sales are on or above plan;
 * a practical fix for her problem on "watch"; the bank branch only when "at risk". Consecutive weeks get
 * different advice, unless the status and the problem are both unchanged (then it says so).
 */
export function pickAdvice(status: CheckinStatus, problem: string, business: BusinessType, previous?: PreviousAdvice | null): { fix: Fix; repeated: boolean; text: { hi: string; en: string } } {
  const { fixes } = loadFixes();
  let pool = fixes.filter((f) => f.status.includes(status) && (!f.business || f.business.includes(business)));
  if (status === "watch") {
    const forProblem = pool.filter((f) => (f.problem ?? "none") === problem);
    pool = forProblem.length ? forProblem : pool.filter((f) => (f.problem ?? "none") === "none");
  }
  if (!pool.length) throw new Error(`no advice for ${status}/${problem}`);
  const unchanged = previous && previous.status === status && previous.problem === problem;
  const same = unchanged ? pool.find((f) => f.id === previous.fixId) : undefined;
  if (same) return { fix: same, repeated: true, text: { hi: SAME_AS_LAST.hi + same.hi, en: SAME_AS_LAST.en + same.en } };
  const fix = pool.find((f) => f.id !== previous?.fixId) ?? pool[0];
  return { fix, repeated: false, text: { hi: fix.hi, en: fix.en } };
}

/** Praise belongs to the suggestion only (said once). */
const PRAISE = /well done|great job|बहुत बढ़िया|शाबाश/i;

export const STATUS_TEXT = {
  // no praise here: the growth suggestion carries it, so "Well done!" is said once
  above_plan: { hi: "योजना से आगे।", en: "Above plan." },
  on_track: { hi: "सब ठीक चल रहा है।", en: "Everything is on track." },
  watch: { hi: "ध्यान देने का समय है।", en: "Time to pay attention." },
  at_risk: { hi: "ख़तरा है: किस्त पर असर पड़ सकता है।", en: "At risk: the instalment may be affected." },
} as const;

/** The weekly note, built only from engine numbers. The suggestion is shown separately (once). */
export function messageTemplate(r: WeekResult, units: UnitWords, lang: Lang): string {
  const profit = groupIndian(toRupees(r.projectedMonthlyProfitP));
  const emi = groupIndian(toRupees(r.emiP));
  const sold = groupIndian(r.unitsSold);
  const unitLabel = unitFor(units, r.unitsSold, lang);
  const from = r.fullSalesFromMonth;
  if (lang === "hi") {
    const window =
      r.windowWeeks > 1 ? `पिछले ${r.windowWeeks} हफ़्तों में ${groupIndian(r.windowUnits)} बिके, योजना ${r.windowPlanUnits} की थी (${r.rollingPercent}%)। ` : "";
    return (
      `हफ़्ता ${r.week}: ${STATUS_TEXT[r.status].hi} इस हफ़्ते ${r.daysWorked} दिन में ${sold} ${unitLabel} बिके; इन दिनों की योजना ${r.expectedUnits} की थी। ` +
      `${window}${from ? `अभी शुरुआत है, इसलिए योजना कम रखी है। बिक्री योजना जैसी बढ़ी, तो महीने ${from} से हर महीने की बचत` : "इसी रफ़्तार से महीने की बचत"} लगभग ₹${profit} बनती है, और किस्त ₹${emi} है।`
    );
  }
  const window = r.windowWeeks > 1 ? `Last ${r.windowWeeks} weeks: ${groupIndian(r.windowUnits)} sold against a plan of ${r.windowPlanUnits} (${r.rollingPercent}%). ` : "";
  return (
    `Week ${r.week}: ${STATUS_TEXT[r.status].en} This week: ${sold} ${unitLabel} sold in ${r.daysWorked} days; the plan for those days was ${r.expectedUnits}. ` +
    `${window}${from ? `These are your first months, so the plan is lower. If sales grow as planned, from month ${from}` : "At that pace,"} you keep about ₹${profit} a month after costs, and the instalment is ₹${emi}.`
  );
}

registerMock("checkin.fix", (req) => String(req.context.template));

export interface StoredCheckin {
  input: WeekInput;
  result: WeekResult;
  fixId: string;
  fixHi: string;
  fixEn: string;
  /** True when the advice is the same as last week (status and problem unchanged). */
  repeated?: boolean;
  message: { hi: string; en: string };
}

/** `llm` null: the note is the template (sample weeks, where no one should wait for twelve LLM calls). */
export async function evaluateAndDescribe(
  llm: LLMProvider | null,
  file: ProjectFileDoc,
  history: WeekInput[],
  week: number,
  lang: Lang,
  previous?: StoredCheckin | null,
): Promise<StoredCheckin> {
  const plan = chosenEvaluation(file).plan;
  const result = evaluateWeek(plan, history, week, checkinParamsFromConfig());
  const input = history.find((h) => h.week === week)!;
  const prev = previous ? { status: previous.result.status, problem: previous.input.problem, fixId: previous.fixId } : null;
  const advice = pickAdvice(result.status, input.problem, file.input.businessType, prev);
  const units = unitWords(file.input.businessType);
  const tpl = (l: Lang) => messageTemplate(result, units, l);
  const other: Lang = lang === "hi" ? "en" : "hi";
  const note = (text: string): StoredCheckin => ({
    input,
    result,
    fixId: advice.fix.id,
    fixHi: advice.text.hi,
    fixEn: advice.text.en,
    repeated: advice.repeated,
    message: { [lang]: text, [other]: tpl(other) } as StoredCheckin["message"],
  });
  // The figures and their conditions ("if sales grow as planned") are said by code, unless rewriting is switched on.
  if (!llm || !getSettings().aiRewrites) return note(tpl(lang));
  const out = await generateChecked({
    llm,
    lang,
    request: {
      task: "checkin.fix",
      system:
        "You are a supportive business mentor. Rewrite this weekly check-in note for a first-time woman founder in 2-4 short, " +
        "simple sentences. Keep the status and every number exactly as written, with ₹ before amounts. Do not add any advice, " +
        "suggestion or praise (no 'well done'): those are shown separately.",
      prompt: tpl(lang),
      context: { template: tpl(lang) },
    },
    allowed: [...engineNumbers(result), ...history.map((h) => h.unitsSold)],
    fallback: () => tpl(lang),
    maxAttempts: 2,
    accept: (t) => (PRAISE.test(t) ? "it adds praise; the suggestion already says it" : /\bRs\b/.test(t) ? "write ₹, not Rs" : null),
  });
  return note(out.text);
}

/** SIMULATED weeks for the demo: the sample series scaled to her plan's expected weekly sales. */
export function simulatedWeek(file: ProjectFileDoc, week: number): WeekInput {
  const s = loadDemoSeries().find((w) => w.week === week);
  if (!s) throw new Error(`no simulated data for week ${week}`);
  const expected = weeklyPlanUnits(chosenEvaluation(file).plan, s.days_worked, week);
  return { week, unitsSold: Math.round(s.sales_ratio * expected), daysWorked: s.days_worked, problem: s.problem };
}
