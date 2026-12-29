/** Hard eligibility checks from schemes.yaml. These run in code, before any LLM. */
import { formatInr, toPaise } from "./money.js";

/** Display names for Mudra categories. */
export const MUDRA_CATEGORY_LABEL: Record<string, { en: string; hi: string }> = {
  shishu: { en: "Shishu", hi: "शिशु" },
  kishore: { en: "Kishor", hi: "किशोर" },
  tarun: { en: "Tarun", hi: "तरुण" },
  tarun_plus: { en: "Tarun Plus", hi: "तरुण प्लस" },
};
const catLabel = (c: string | null, lang: "en" | "hi") => (c ? (MUDRA_CATEGORY_LABEL[c]?.[lang] ?? c) : "");
import type { EngineParams } from "./params.js";
import type { EligibilityCheck, Plan, ProjectInput } from "./types.js";

export function matchExcludedActivity(text: string, excluded: string[]): string | null {
  const t = ` ${text.toLowerCase()} `;
  return excluded.find((e) => t.includes(e.toLowerCase())) ?? null;
}

/** Checks about the person/activity: no project size change can fix these. */
export function personChecks(input: ProjectInput, params: EngineParams): EligibilityCheck[] {
  const minAge = input.scheme === "pmegp" ? params.pmegp.minAge : params.mudra.minAge;
  const checks: EligibilityCheck[] = [
    {
      id: "min_age",
      kind: "person",
      passed: input.age >= minAge,
      messageEn: `Applicant must be at least ${minAge} years old (stated age ${input.age}).`,
      messageHi: `आवेदक की उम्र कम से कम ${minAge} साल होनी चाहिए (आपकी उम्र ${input.age} साल है)।`,
    },
  ];
  if (input.scheme === "pmegp") {
    const hit = matchExcludedActivity(`${input.activity} ${input.businessType}`, params.pmegp.excludedActivities);
    checks.push({
      id: "excluded_activity",
      kind: "person",
      passed: hit === null,
      messageEn: hit ? `"${hit}" is on the PMEGP negative list.` : "Activity is not on the PMEGP negative list.",
      messageHi: hit
        ? `आपका काम PMEGP में मना किए गए कामों की सूची में आता है।`
        : "यह काम PMEGP में मना किए गए कामों की सूची में नहीं है।",
    });
  }
  return checks;
}

/** Checks that depend on project size: a smaller project can fix these. */
export function sizeChecks(input: ProjectInput, params: EngineParams, plan: Plan): EligibilityCheck[] {
  if (input.scheme === "pmegp") {
    const maxP = toPaise(params.pmegp.maxProjectCostRupees[input.sector]);
    const ok = plan.means.projectCostP <= maxP;
    return [
      {
        id: "project_ceiling",
        kind: "size",
        passed: ok,
        messageEn: `PMEGP ${input.sector} project cost limit is ${formatInr(maxP)}; this project is ${formatInr(plan.means.projectCostP)}.`,
        messageHi: `PMEGP में ${input.sector === "service" ? "सेवा" : "उत्पादन"} परियोजना की सीमा ${formatInr(maxP)} है; आपकी परियोजना ${formatInr(plan.means.projectCostP)} की है।`,
      },
    ];
  }
  const cat = plan.mudraCategory;
  const catParam = params.mudra.categories.find((c) => c.id === cat);
  const top = params.mudra.categories[params.mudra.categories.length - 1];
  const topP = toPaise(top.maxRupees);
  if (!catParam) {
    return [
      {
        id: "mudra_limit",
        kind: "size",
        passed: false,
        messageEn: `Mudra loans go up to ${formatInr(topP)}; this loan is ${formatInr(plan.means.loanP)}.`,
        messageHi: `मुद्रा लोन ${formatInr(topP)} तक ही मिलता है; आपका लोन ${formatInr(plan.means.loanP)} का है।`,
      },
    ];
  }
  const repeatOk = !catParam.requiresRepeatBorrower || input.isRepeatBorrower;
  return [
    {
      id: "mudra_limit",
      kind: "size",
      passed: repeatOk,
      messageEn: repeatOk
        ? `Loan fits the Mudra ${catLabel(cat, "en")} category.`
        : `Mudra ${catLabel(cat, "en")} is only for borrowers who repaid an earlier Tarun loan.`,
      messageHi: repeatOk
        ? `लोन मुद्रा की ${catLabel(cat, "hi")} श्रेणी में आता है।`
        : `मुद्रा ${catLabel(cat, "hi")} सिर्फ़ उनके लिए है जिन्होंने पहले तरुण लोन चुकाया हो।`,
    },
  ];
}
