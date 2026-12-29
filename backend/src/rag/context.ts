/**
 * Context for scheme questions: her saved profile, the scheme shown on her page, and the last questions
 * in the box. A vague question ("the scheme you suggested") is resolved to a scheme and rewritten into a
 * standalone query before searching, so it is never silently answered about a different scheme.
 */
import { getConfig } from "../config/schemes.js";
import { formatInr, toPaise } from "../engine/money.js";
import type { Lang } from "../lib/lang.js";

export type SchemeId = "pmegp" | "mudra" | "fssai";

export interface AskContext {
  profile: { businessType: string; area: "rural" | "urban"; gender: "female" | "male" | "other"; socialCategory: string; sector?: "manufacturing" | "service" };
  /** The scheme shown on her page. */
  recommended: "pmegp" | "mudra";
  /** Schemes whose eligibility checks she passes. */
  eligible: string[];
  mudraCategory: string | null;
  /** Last few questions and answers in this box, oldest first. */
  history: Array<{ q: string; a: string }>;
  /** Her own figures from the finance engine (rupees), so answers can say "₹39,655", not only "35%". */
  figures?: { projectCost: number; ownContribution: number; subsidy: number; loan: number; effectiveLoan: number; lockInYears: number; emi: number };
}

const norm = (t: string) => ` ${t.normalize("NFC").toLowerCase().replace(/[.,!?।:;"“”()]/g, " ").replace(/\s+/g, " ")} `;
const any = (t: string, words: string[]) => words.some((w) => norm(t).includes(` ${w.normalize("NFC")} `) || (w.includes(" ") && norm(t).includes(w)));

const NAMED: Array<[SchemeId, string[]]> = [
  ["fssai", ["fssai", "foscos", "food licence", "food license", "food safety", "एफएसएसएआई", "खाद्य लाइसेंस"]],
  ["mudra", ["mudra", "pmmy", "shishu", "kishor", "kishore", "tarun", "मुद्रा", "शिशु", "किशोर", "तरुण"]],
  ["pmegp", ["pmegp", "pm egp", "kvic", "margin money", "पीएमईजीपी"]],
];
/** "the scheme you suggested", "my scheme": always the one on her page. */
const SUGGESTED = [
  "suggest", "suggested", "recommend", "recommended", "my scheme", "your suggestion", "you told", "you said",
  "sujhai", "sujhaya", "sujhav", "batayi", "bataya", "meri yojana", "सुझाई", "सुझाया", "सुझाव", "बताई", "बताया", "मेरी योजना", "आपकी योजना",
];

/** A scheme named explicitly in the text, if any. */
export function namedScheme(text: string): SchemeId | null {
  for (const [id, words] of NAMED) if (any(text, words)) return id;
  return null;
}

/** Which scheme the question is about: named > "the one you suggested" > the last one discussed > the one on her page. */
export function resolveScheme(question: string, ctx: AskContext): SchemeId {
  const named = namedScheme(question);
  if (named) return named;
  if (any(question, SUGGESTED)) return ctx.recommended;
  for (const h of [...ctx.history].reverse()) {
    const prev = namedScheme(h.q);
    if (prev) return prev;
  }
  return ctx.recommended;
}

export const SCHEME_NAME: Record<SchemeId, { hi: string; en: string }> = {
  pmegp: { hi: "PMEGP", en: "PMEGP" },
  mudra: { hi: "मुद्रा", en: "Mudra (PMMY)" },
  fssai: { hi: "FSSAI पंजीकरण", en: "FSSAI registration" },
};
const BUSINESS_EN: Record<string, string> = { tailoring: "tailoring", snacks: "snack-making", beauty_parlour: "beauty parlour" };

/** e.g. "PMEGP for a tailoring unit in a rural area for a woman applicant. Question: ..." */
export function standaloneQuery(question: string, ctx: AskContext, scheme: SchemeId): string {
  const p = ctx.profile;
  const who = p.gender === "female" ? "a woman applicant" : "an applicant";
  const cat = p.socialCategory && p.socialCategory !== "general" ? ` (${p.socialCategory.toUpperCase()} category)` : "";
  return `${SCHEME_NAME[scheme].en} for a ${BUSINESS_EN[p.businessType] ?? p.businessType} unit in a ${p.area} area for ${who}${cat}. Question: ${question}`;
}

/** Which scheme a document belongs to (by its id in data/schemes/sources.yaml). */
export const docSchemeOf = (docId: string): SchemeId | null =>
  docId.startsWith("mudra") ? "mudra" : docId.startsWith("pmegp") ? "pmegp" : docId.startsWith("fssai") ? "fssai" : null;

/** The source line of an answer that comes from schemes.yaml (no official document is loaded). */
export const SETTINGS_SOURCE = {
  hi: "स्रोत: तैयार की योजना सेटिंग (अभी सरकारी दस्तावेज़ से जाँची नहीं गई)",
  en: "Source: Taiyaar scheme settings (not yet checked against the official document)",
} as const;

export const SETTINGS_LABEL = {
  hi: "योजना की सेटिंग से (अभी सरकारी दस्तावेज़ से जाँचा नहीं गया)",
  en: "From scheme settings (not yet verified against the official document)",
} as const;

interface Fact {
  keys: string[];
  text: Record<Lang, string>;
  source: string;
}

const pct = (r: number) => `${Math.round(r * 100)}%`;

function pmegpFacts(ctx: AskContext): Fact[] {
  const cfg = getConfig();
  const p = ctx.profile;
  const specialList = cfg.v<string[]>("pmegp.special_categories");
  const special = p.gender === "female" || specialList.includes(p.socialCategory);
  const group = special ? "special" : "general";
  const subsidy = cfg.v<number>(`pmegp.margin_money_rate.${group}.${p.area}`);
  const own = cfg.v<number>(`pmegp.own_contribution_rate.${group}`);
  const maxM = formatInr(toPaise(cfg.v<number>("pmegp.max_project_cost.manufacturing")));
  const maxS = formatInr(toPaise(cfg.v<number>("pmegp.max_project_cost.service")));
  const minAge = cfg.v<number>("pmegp.min_age");
  const groupHi = special ? "विशेष श्रेणी" : "सामान्य श्रेणी";
  const areaHi = p.area === "rural" ? "ग्रामीण" : "शहरी";
  const maxHi = p.sector === "manufacturing" ? `उत्पादन इकाई के लिए ${maxM}` : p.sector === "service" ? `सेवा इकाई के लिए ${maxS}` : `उत्पादन इकाई के लिए ${maxM} और सेवा इकाई के लिए ${maxS}`;
  const maxEn = p.sector === "manufacturing" ? `${maxM} for a manufacturing unit` : p.sector === "service" ? `${maxS} for a service unit` : `${maxM} for a manufacturing unit and ${maxS} for a service unit`;
  const f = ctx.figures;
  const years = f?.lockInYears || cfg.v<number>("pmegp.subsidy_lock_in_years");
  const rs = (n: number) => formatInr(toPaise(n));
  return [
    {
      keys: ["subsid", "margin", "grant", "sarkari madad", "सब्सिडी", "अनुदान", "मार्जिन", "सरकारी मदद", "सहायता"],
      text: f
        ? {
            hi: `PMEGP में आपकी सब्सिडी (सरकारी सहायता) परियोजना लागत का ${pct(subsidy)} है (${groupHi}, ${areaHi}): आपकी ${rs(f.projectCost)} की लागत पर ${rs(f.subsidy)}।`,
            en: `Under PMEGP your subsidy (margin money) is ${pct(subsidy)} of the project cost (${group} category, ${p.area}): ${rs(f.subsidy)} on your project cost of ${rs(f.projectCost)}.`,
          }
        : {
            hi: `PMEGP में आपके लिए सब्सिडी (सरकारी सहायता) परियोजना लागत का ${pct(subsidy)} है (${groupHi}, ${areaHi})।`,
            en: `Under PMEGP your subsidy (margin money) is ${pct(subsidy)} of the project cost (${group} category, ${p.area}).`,
          },
      source: cfg.source(`pmegp.margin_money_rate.${group}.${p.area}`),
    },
    {
      // "when will it come?": it never comes to her as cash; the bank holds it, then reduces the loan
      keys: ["subsid", "when", "kab", "lock", "deposit", "how long", "कब", "जमा", "सब्सिडी", "सहायता", "margin"],
      text: f
        ? {
            hi: `यह पैसा आपके हाथ में नहीं आता: लोन मिलते समय बैंक इसे ${years} साल तक आपके नाम से जमा रखता है, फिर इसे आपके लोन में से घटा देता है। तब लोन ${rs(f.loan)} से घटकर लगभग ${rs(f.effectiveLoan)} रह जाता है। तब तक किस्त पूरे लोन पर बनती है।`,
            en: `It does not come to you as cash: when the loan is given, the bank keeps it in a deposit in your name for ${years} years, and then it is adjusted against your loan, which goes down from ${rs(f.loan)} to about ${rs(f.effectiveLoan)}. Until then the instalment is on the full loan.`,
          }
        : {
            hi: `यह पैसा आपके हाथ में नहीं आता: बैंक इसे ${years} साल तक जमा रखता है, फिर इसे आपके लोन में से घटा देता है।`,
            en: `It does not come to you as cash: the bank keeps it for ${years} years and then it is adjusted against your loan.`,
          },
      source: cfg.source("pmegp.subsidy_lock_in_years"),
    },
    {
      keys: ["own", "contribution", "myself", "apna hissa", "khud", "अपना", "हिस्सा", "योगदान", "ख़ुद", "खुद"],
      text: f
        ? { hi: `आपको परियोजना लागत का ${pct(own)} ख़ुद लगाना होगा: ${rs(f.ownContribution)}।`, en: `You put in ${pct(own)} of the project cost yourself: ${rs(f.ownContribution)}.` }
        : { hi: `आपको परियोजना लागत का ${pct(own)} ख़ुद लगाना होगा।`, en: `You put in ${pct(own)} of the project cost yourself.` },
      source: cfg.source(`pmegp.own_contribution_rate.${group}`),
    },
    ...(f
      ? [
          {
            keys: ["how much loan", "kitna loan", "loan amount", "bank give", "bank lend", "कितना लोन", "लोन कितना", "बैंक कितना"],
            text: {
              hi: `बैंक लागत में से आपका हिस्सा छोड़कर बाक़ी देता है: आपके लिए ${rs(f.loan)} का लोन, जिसकी किस्त लगभग ${rs(f.emi)} महीना है।`,
              en: `The bank lends the project cost minus your share: ${rs(f.loan)} for you, with an instalment of about ${rs(f.emi)} a month.`,
            },
            source: cfg.source(`pmegp.own_contribution_rate.${group}`),
          },
        ]
      : []),
    {
      keys: ["limit", "max", "maximum", "ceiling", "सीमा", "अधिकतम", "ज़्यादा से ज़्यादा", "लागत"],
      text: { hi: `PMEGP में ज़्यादा से ज़्यादा परियोजना लागत ${maxHi} है।`, en: `The highest project cost allowed under PMEGP is ${maxEn}.` },
      source: cfg.source("pmegp.max_project_cost.manufacturing"),
    },
    {
      keys: ["age", "umar", "umra", "उम्र", "आयु"],
      text: { hi: `आवेदन के लिए उम्र कम से कम ${minAge} साल होनी चाहिए।`, en: `You must be at least ${minAge} years old to apply.` },
      source: cfg.source("pmegp.min_age"),
    },
    {
      keys: ["training", "edp", "prashikshan", "प्रशिक्षण", "ट्रेनिंग"],
      text: { hi: "लोन मिलने से पहले उद्यमिता प्रशिक्षण (EDP) पूरा करना ज़रूरी है।", en: "You must finish the entrepreneurship training (EDP) before the loan is released." },
      source: cfg.source("pmegp.edp_training.mandatory"),
    },
  ];
}

function mudraFacts(ctx: AskContext): Fact[] {
  const cfg = getConfig();
  const r = (k: string) => formatInr(toPaise(cfg.v<number>(`mudra.categories.${k}.max_loan`)));
  const f = ctx.figures;
  const rs = (n: number) => formatInr(toPaise(n));
  return [
    ...(f
      ? [
          {
            keys: ["how much loan", "kitna loan", "loan amount", "bank give", "bank lend", "own", "myself", "कितना लोन", "लोन कितना", "अपना", "हिस्सा"],
            text: {
              hi: `आपकी योजना में ${rs(f.projectCost)} की लागत पर आपका हिस्सा ${rs(f.ownContribution)} है और बैंक ${rs(f.loan)} का लोन देगा; किस्त लगभग ${rs(f.emi)} महीना।`,
              en: `For your project cost of ${rs(f.projectCost)}, your share is ${rs(f.ownContribution)} and the bank lends ${rs(f.loan)}, with an instalment of about ${rs(f.emi)} a month.`,
            },
            source: cfg.source("mudra.own_contribution_rate"),
          },
        ]
      : []),
    {
      keys: ["limit", "max", "maximum", "how much loan", "kitna loan", "shishu", "kishor", "kishore", "tarun", "सीमा", "शिशु", "किशोर", "तरुण"],
      text: {
        hi: `मुद्रा में शिशु लोन ${r("shishu")} तक, किशोर ${r("kishore")} तक और तरुण ${r("tarun")} तक होता है।`,
        en: `Under Mudra, Shishu loans go up to ${r("shishu")}, Kishor up to ${r("kishore")} and Tarun up to ${r("tarun")}.`,
      },
      source: cfg.source("mudra.categories.kishore.max_loan"),
    },
    {
      keys: ["subsid", "grant", "सब्सिडी", "अनुदान"],
      text: { hi: "मुद्रा एक लोन योजना है; इसमें पूँजी सब्सिडी नहीं मिलती।", en: "Mudra is a loan scheme; it has no capital subsidy." },
      source: cfg.source("mudra.subsidy_rate"),
    },
  ];
}

export interface SettingsAnswer {
  found: boolean;
  answer: string;
  sources: string[];
}

/**
 * The scheme's official document is not loaded: answer from schemes.yaml, clearly labelled, or say the
 * guideline is not loaded. Never about another scheme.
 */
export function settingsAnswer(question: string, scheme: SchemeId, ctx: AskContext, lang: Lang): SettingsAnswer {
  const facts = scheme === "pmegp" ? pmegpFacts(ctx) : scheme === "mudra" ? mudraFacts(ctx) : [];
  const name = SCHEME_NAME[scheme][lang];
  const notLoaded =
    lang === "hi"
      ? `${name} का सरकारी दिशानिर्देश अभी लोड नहीं है, इसलिए पक्की जानकारी के लिए DIC कार्यालय या बैंक शाखा से पूछें।`
      : `The official ${name} guideline is not loaded yet, so please confirm with the DIC office or your bank branch.`;
  if (!facts.length) return { found: false, answer: notLoaded, sources: [] };
  const matched = facts.filter((f) => any(question, f.keys) || f.keys.some((k) => k.length >= 4 && norm(question).includes(k)));
  // a general question ("tell me about the scheme you suggested") gets the main facts
  const use = matched.length ? matched : facts.filter((x) => !x.keys.includes("when")).slice(0, 3);
  return {
    found: true,
    answer: `${SETTINGS_LABEL[lang]}: ${use.map((f) => f.text[lang]).join(" ")} ${notLoaded}`,
    sources: [...new Set(use.map((f) => f.source))],
  };
}
