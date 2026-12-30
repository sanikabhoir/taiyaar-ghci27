/**
 * Where to apply for PMEGP (the official portal or the DIC/KVIC office, which also have the latest status), and
 * the same project worked out as a Mudra loan, as another option to compare.
 */
import { loadBenchmark } from "../config/data.js";
import { paramsFromConfig } from "../config/engineParams.js";
import { getConfig, type SchemeConfig } from "../config/schemes.js";
import { toRupees } from "../engine/money.js";
import type { ProjectInput, Verdict } from "../engine/types.js";
import { evaluateProject } from "../engine/verdict.js";

export interface SchemeNotice {
  url: string;
  hi: string;
  en: string;
  /** The same business with a Mudra loan (engine figures, rupees); null when Mudra does not fit it either. */
  mudra: { category: string | null; projectCost: number; ownContribution: number; loan: number; emi: number; verdict: Verdict } | null;
}

/** Null when her scheme is not PMEGP. */
export function schemeNotice(input: ProjectInput, cfg: SchemeConfig = getConfig()): SchemeNotice | null {
  if (input.scheme !== "pmegp") return null;
  const s = cfg.v<{ url: string; hi: string; en: string }>("pmegp.where_to_apply");
  const r = evaluateProject({ ...input, scheme: "mudra" }, paramsFromConfig(cfg), loadBenchmark(input.businessType));
  const ev = r.suggested ?? r.full;
  const m = ev.plan.means;
  return {
    url: s.url,
    hi: s.hi,
    en: s.en,
    mudra:
      r.verdict === "NOT_YET"
        ? null
        : { category: ev.plan.mudraCategory, projectCost: toRupees(m.projectCostP), ownContribution: toRupees(m.ownContributionP), loan: toRupees(m.loanP), emi: toRupees(ev.plan.emiP), verdict: r.verdict },
  };
}
