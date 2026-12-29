/**
 * What she should know before applying: whether PMEGP takes new applications (from the official portal, with
 * the date we looked), and the same project worked out as a Mudra loan, so she is never left without a way.
 */
import { loadBenchmark } from "../config/data.js";
import { paramsFromConfig } from "../config/engineParams.js";
import { getConfig, type SchemeConfig } from "../config/schemes.js";
import { toRupees } from "../engine/money.js";
import type { ProjectInput, Verdict } from "../engine/types.js";
import { evaluateProject } from "../engine/verdict.js";

export interface SchemeNotice {
  checkedOn: string;
  url: string;
  hi: string;
  en: string;
  /** The same business with a Mudra loan (engine figures, rupees); null when Mudra does not fit it either. */
  mudra: { category: string | null; projectCost: number; ownContribution: number; loan: number; emi: number; verdict: Verdict } | null;
}

/** Null when there is nothing to warn about. */
export function schemeNotice(input: ProjectInput, cfg: SchemeConfig = getConfig()): SchemeNotice | null {
  if (input.scheme !== "pmegp") return null;
  const s = cfg.v<{ open: boolean; checked_on: string; url: string; hi: string; en: string }>("pmegp.application_status");
  if (s.open) return null;
  const r = evaluateProject({ ...input, scheme: "mudra" }, paramsFromConfig(cfg), loadBenchmark(input.businessType));
  const ev = r.suggested ?? r.full;
  const m = ev.plan.means;
  return {
    checkedOn: s.checked_on,
    url: s.url,
    hi: s.hi,
    en: s.en,
    mudra:
      r.verdict === "NOT_YET"
        ? null
        : { category: ev.plan.mudraCategory, projectCost: toRupees(m.projectCostP), ownContribution: toRupees(m.ownContributionP), loan: toRupees(m.loanP), emi: toRupees(ev.plan.emiP), verdict: r.verdict },
  };
}
