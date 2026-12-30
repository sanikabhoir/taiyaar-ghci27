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
  /** Her document checklist, in both languages. */
  papers?: Record<Lang, string[]>;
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

/** "tell me about this scheme": a general question. */
const THIS_SCHEME = ["about this scheme", "about the scheme", "about my scheme", "is yojana ke baare", "इस योजना के बारे", "योजना क्या है", "what is pmegp"];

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
  hi: "स्रोत: तैयार की योजना सेटिंग",
  en: "Source: Taiyaar scheme settings",
} as const;

/** Rules were verified against the official documents; planning assumptions have no official source. */
const SETTINGS_LABEL = {
  rule: { hi: "योजना के जाँचे हुए नियमों से", en: "From the verified scheme rules" },
  assumption: { hi: "तैयार के अनुमान से (बैंक तय करेगा)", en: "From Taiyaar's planning assumptions (the bank decides)" },
} as const;

interface Fact {
  /** Short name; the AI may pick a fact by it (see answer.ts). */
  id: string;
  keys: string[];
  text: Record<Lang, string>;
  /** The schemes.yaml parameter the fact comes from. */
  param: string;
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
  const edpFree = cfg.v<number>("pmegp.edp_training.optional_max_project_cost");
  const groupHi = special ? "विशेष श्रेणी" : "सामान्य श्रेणी";
  const areaHi = p.area === "rural" ? "ग्रामीण" : "शहरी";
  const maxHi = p.sector === "manufacturing" ? `उत्पादन इकाई के लिए ${maxM}` : p.sector === "service" ? `सेवा इकाई के लिए ${maxS}` : `उत्पादन इकाई के लिए ${maxM} और सेवा इकाई के लिए ${maxS}`;
  const maxEn = p.sector === "manufacturing" ? `${maxM} for a manufacturing unit` : p.sector === "service" ? `${maxS} for a service unit` : `${maxM} for a manufacturing unit and ${maxS} for a service unit`;
  // her figures are for the scheme on her page only
  const f = ctx.recommended === "pmegp" ? ctx.figures : undefined;
  const years = f?.lockInYears || cfg.v<number>("pmegp.subsidy_lock_in_years");
  const rs = (n: number) => formatInr(toPaise(n));
  const collateral = cfg.v<number>("pmegp.collateral_free_max_loan");
  const repayMin = cfg.v<number>("pmegp.repayment_years.min");
  const repayMax = cfg.v<number>("pmegp.repayment_years.max");
  const bankDays = cfg.v<number>("pmegp.bank_decision_days");
  const closed = !cfg.v<{ open: boolean }>("pmegp.application_status").open;
  const closedHi = closed ? " जब हमने पिछली बार देखा, वहाँ नए आवेदन बंद थे; पहले वेबसाइट देखें या DIC से पूछें।" : "";
  const closedEn = closed ? " When we last looked, new applications were closed there; check the website or ask the DIC first." : "";
  return [
    {
      id: "subsidy",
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
      param: `pmegp.margin_money_rate.${group}.${p.area}`,
    },
    {
      // "when will it come?": it never comes to her as cash; the bank holds it, then reduces the loan
      id: "subsidy_when",
      keys: ["subsid", "lock", "deposit", "जमा", "सब्सिडी", "सहायता", "margin"],
      text: f
        ? {
            hi: `यह पैसा आपके हाथ में नहीं आता: लोन मिलते समय बैंक इसे ${years} साल तक आपके नाम से जमा रखता है, फिर इसे आपके लोन में से घटा देता है। तब लोन ${rs(f.loan)} से घटकर लगभग ${rs(f.effectiveLoan)} रह जाता है। तब तक किस्त पूरे लोन पर बनती है।`,
            en: `It does not come to you as cash: when the loan is given, the bank keeps it in a deposit in your name for ${years} years, and then it is adjusted against your loan, which goes down from ${rs(f.loan)} to about ${rs(f.effectiveLoan)}. Until then the instalment is on the full loan.`,
          }
        : {
            hi: `यह पैसा आपके हाथ में नहीं आता: बैंक इसे ${years} साल तक जमा रखता है, फिर इसे आपके लोन में से घटा देता है।`,
            en: `It does not come to you as cash: the bank keeps it for ${years} years and then it is adjusted against your loan.`,
          },
      param: "pmegp.subsidy_lock_in_years",
    },
    {
      id: "own_share",
      keys: ["own", "contribution", "myself", "apna hissa", "khud", "अपना", "हिस्सा", "योगदान", "ख़ुद", "खुद"],
      text: f
        ? { hi: `आपको परियोजना लागत का ${pct(own)} ख़ुद लगाना होगा: ${rs(f.ownContribution)}।`, en: `You put in ${pct(own)} of the project cost yourself: ${rs(f.ownContribution)}.` }
        : { hi: `आपको परियोजना लागत का ${pct(own)} ख़ुद लगाना होगा।`, en: `You put in ${pct(own)} of the project cost yourself.` },
      param: `pmegp.own_contribution_rate.${group}`,
    },
    ...(f
      ? [
          {
            id: "loan_amount",
      keys: ["how much loan", "kitna loan", "loan amount", "bank give", "bank lend", "कितना लोन", "लोन कितना", "बैंक कितना"],
            text: {
              hi: `बैंक लागत में से आपका हिस्सा छोड़कर बाक़ी देता है: आपके लिए ${rs(f.loan)} का लोन, जिसकी किस्त लगभग ${rs(f.emi)} महीना है।`,
              en: `The bank lends the project cost minus your share: ${rs(f.loan)} for you, with an instalment of about ${rs(f.emi)} a month.`,
            },
            param: `pmegp.own_contribution_rate.${group}`,
          },
        ]
      : []),
    {
      id: "project_limit",
      keys: ["limit", "max", "maximum", "ceiling", "सीमा", "अधिकतम", "ज़्यादा से ज़्यादा", "लागत"],
      text: { hi: `PMEGP में ज़्यादा से ज़्यादा परियोजना लागत ${maxHi} है।`, en: `The highest project cost allowed under PMEGP is ${maxEn}.` },
      param: "pmegp.max_project_cost.manufacturing",
    },
    {
      id: "age",
      keys: ["age", "umar", "umra", "उम्र", "आयु"],
      text: { hi: `आवेदन के लिए उम्र कम से कम ${minAge} साल होनी चाहिए।`, en: `You must be at least ${minAge} years old to apply.` },
      param: "pmegp.min_age",
    },
    {
      id: "training",
      keys: ["training", "edp", "prashikshan", "प्रशिक्षण", "ट्रेनिंग"],
      text:
        f && f.projectCost <= edpFree
          ? {
              hi: `${rs(edpFree)} तक की परियोजना के लिए उद्यमिता प्रशिक्षण (EDP) अनिवार्य नहीं है, और आपकी परियोजना ${rs(f.projectCost)} की है। पर सब्सिडी के लिए प्रशिक्षण का प्रमाण पत्र माँगा जा सकता है, इसलिए DIC से पूछ लें।`,
              en: `The entrepreneurship training (EDP) is not compulsory for projects up to ${rs(edpFree)}, and yours is ${rs(f.projectCost)}. The certificate may still be asked for with the subsidy, so check with the DIC.`,
            }
          : {
              hi: `लोन मिलने से पहले उद्यमिता प्रशिक्षण (EDP) पूरा करना ज़रूरी है। ${rs(edpFree)} तक की परियोजना के लिए यह अनिवार्य नहीं है।`,
              en: `You must finish the entrepreneurship training (EDP) before the loan is released. It is not compulsory for projects up to ${rs(edpFree)}.`,
            },
      param: "pmegp.edp_training.optional_max_project_cost",
    },
    {
      id: "family",
      keys: ["family", "husband", "spouse", "wife", "both of us", "pati", "parivar", "परिवार", "पति", "पत्नी", "घर से दो"],
      text: {
        hi: "एक परिवार से सिर्फ़ एक व्यक्ति को PMEGP की मदद मिलती है। यहाँ परिवार का मतलब है आप और आपके पति या पत्नी, इसलिए दोनों में से एक ही आवेदन करे।",
        en: "Only one person from a family can get PMEGP support. Family here means you and your husband or wife, so only one of you should apply.",
      },
      param: "pmegp.one_per_family",
    },
    {
      id: "collateral",
      keys: ["collateral", "guarantee", "guarantor", "mortgage", "security", "pledge", "girvi", "zamanat", "गिरवी", "गारंटी", "ज़मानत", "जमानत"],
      text: {
        hi: `${rs(collateral)} तक के लोन पर बैंक गिरवी रखने के लिए कुछ नहीं माँगेगा।${f && f.loan <= collateral ? ` आपका लोन ${rs(f.loan)} का है।` : ""} बैंक आपकी योजना की जाँच फिर भी करेगा।`,
        en: `For loans up to ${rs(collateral)} the bank should not ask you to pledge property or gold.${f && f.loan <= collateral ? ` Your loan is ${rs(f.loan)}.` : ""} The bank will still check your plan.`,
      },
      param: "pmegp.collateral_free_max_loan",
    },
    {
      id: "repayment_time",
      keys: ["repay", "repayment", "years to pay", "how many years", "chukana", "kitne saal", "चुकाना", "चुकाने", "कितने साल", "लौटाना"],
      text: {
        hi: `लोन चुकाने के लिए ${repayMin} से ${repayMax} साल मिल सकते हैं, शुरू की छूट के बाद। सही समय बैंक तय करता है।`,
        en: `You can be given ${repayMin} to ${repayMax} years to repay, after a first break from full payments. The bank decides the exact time.`,
      },
      param: "pmegp.repayment_years.min",
    },
    {
      id: "waiting_time",
      keys: ["how long does it take", "how long will it take", "how many days", "kitne din", "kitna samay", "kitna time", "loan kab", "when will i get the loan", "get the loan", "कितने दिन", "कितना समय", "कितना वक़्त", "लोन कब"],
      text: {
        hi: `आवेदन जाँच के बाद बैंक के पास जाता है। बैंक को ${bankDays} दिन में जवाब देना चाहिए, पर इसमें ज़्यादा समय भी लग सकता है। देर हो तो PMEGP की सरकारी वेबसाइट पर शिकायत कर सकती हैं।`,
        en: `After a first check your application goes to the bank. The bank should decide within ${bankDays} days, but it can take longer. If it is late, you can complain on the official PMEGP website.`,
      },
      param: "pmegp.bank_decision_days",
    },
    {
      id: "rejected",
      keys: ["reject", "rejected", "refuse", "refused", "says no", "complain", "complaint", "mana kar", "shikayat", "मना कर", "नामंज़ूर", "ख़ारिज", "रद्द", "शिकायत", "रिजेक्ट"],
      text: {
        hi: "आवेदन रद्द हो तो उसका कारण आपको बताया जाता है। आप सहमत न हों, तो PMEGP की सरकारी वेबसाइट पर या DIC के बड़े अधिकारी से शिकायत कर सकती हैं।",
        en: "If your application is rejected, you must be told the reason. If you do not agree, you can complain on the official PMEGP website or to the head of the DIC.",
      },
      param: "pmegp.rejection_complaint",
    },
    {
      id: "cannot_pay",
      keys: ["waive", "waived", "waiver", "stop paying", "cannot pay", "can't pay", "not pay", "don't pay", "loan maaf", "maaf", "माफ़", "माफ", "नहीं चुका", "न चुका", "नहीं भर", "न भर"],
      text: {
        hi: "यह लोन है, इसे चुकाना होता है; दिशानिर्देश में लोन माफ़ होने की कोई बात नहीं है। 3 साल से पहले लोन डूब जाए, तो सब्सिडी भी वापस चली जाती है। किस्त भरने में दिक़्क़त हो तो तुरंत बैंक से बात करें।",
        en: "This is a loan and must be repaid; the guideline says nothing about the loan being waived. If the loan goes bad before 3 years, the subsidy goes back too. If you have trouble paying, talk to the bank at once.",
      },
      param: "pmegp.subsidy_returned_if_unpaid",
    },
    ...(ctx.papers && ctx.recommended === "pmegp"
      ? [
          {
            id: "documents",
            keys: ["document", "documents", "papers", "paper", "certificate", "kagaz", "kagaj", "kaagaz", "dastavez", "काग़ज़", "कागज", "काग़ज़ात", "दस्तावेज़", "दस्तावेज", "प्रमाण पत्र"],
            text: {
              hi: `आपके लिए ज़रूरी कागज़: ${ctx.papers.hi.join("; ")}। पक्की सूची DIC या बैंक से पूछ लें।`,
              en: `The papers you need: ${ctx.papers.en.join("; ")}. Confirm the exact list with the DIC or the bank.`,
            },
            param: "pmegp.documents_to_upload",
          },
        ]
      : []),
    {
      id: "land",
      keys: ["land", "plot", "zameen", "jameen", "ज़मीन", "जमीन"],
      text: {
        hi: "ज़मीन की क़ीमत परियोजना लागत में नहीं जोड़ी जा सकती। बने हुए शेड की क़ीमत या काम की जगह का किराया, ज़्यादा से ज़्यादा 3 साल का, जोड़ा जा सकता है।",
        en: "The cost of land cannot be part of the project cost. A ready-built shed or the rent of a work place can be, for 3 years at most.",
      },
      param: "pmegp.land_cost_excluded",
    },
    {
      id: "how_to_apply",
      keys: ["how to apply", "how do i apply", "where do i apply", "when can i apply", "can i apply now", "where to apply", "online", "offline", "aavedan kaise", "apply kaise", "आवेदन कैसे", "आवेदन कब", "कब आवेदन", "आवेदन कहाँ", "ऑनलाइन"],
      text: {
        hi: `PMEGP का आवेदन सिर्फ़ PMEGP की सरकारी वेबसाइट पर होता है, काग़ज़ पर नहीं।${closedHi}`,
        en: `You can apply for PMEGP only on the official website, pmegp.msme.gov.in, not on paper.${closedEn}`,
      },
      param: "pmegp.online_only",
    },
    {
      id: "aadhaar",
      keys: ["aadhaar", "aadhar", "adhar", "आधार"],
      text: {
        hi: "आवेदन के लिए आधार नंबर ज़रूरी है। इसे सिर्फ़ सरकारी वेबसाइट पर भरें, यहाँ कभी नहीं।",
        en: "Your Aadhaar number is needed to apply. Type it only on the official website, never here.",
      },
      param: "pmegp.aadhaar_mandatory",
    },
    {
      id: "existing_business",
      keys: ["existing business", "existing unit", "already running", "already have a business", "running business", "purana kaam", "पुराना काम", "पहले से काम", "पहले से चल", "चालू काम"],
      text: {
        hi: "PMEGP की यह मदद सिर्फ़ नए काम के लिए है। जिस काम को पहले से किसी सरकारी योजना की सब्सिडी मिल चुकी है, उसे यह मदद नहीं मिलती।",
        en: "This PMEGP support is only for a new business. A business that has already had a subsidy from another government scheme cannot get it.",
      },
      param: "pmegp.new_units_only",
    },
    {
      id: "interest",
      keys: ["interest", "byaj", "ब्याज"],
      text: {
        hi: "ब्याज की दर बैंक तय करता है। लोन के जितने हिस्से के बराबर सब्सिडी बैंक के पास जमा है, उतने हिस्से पर ब्याज नहीं लगता। हमारा हिसाब सावधानी के लिए पूरे लोन पर ब्याज गिनता है।",
        en: "The bank sets the interest rate. No interest is charged on the part of the loan that matches the subsidy kept with the bank. To be careful, our figures count interest on the full loan.",
      },
      param: "pmegp.no_interest_on_subsidy_part",
    },
  ];
}

function mudraFacts(ctx: AskContext): Fact[] {
  const cfg = getConfig();
  const r = (k: string) => formatInr(toPaise(cfg.v<number>(`mudra.categories.${k}.max_loan`)));
  const r2 = formatInr(toPaise(cfg.v<number>("mudra.collateral_free_max_loan")));
  const f = ctx.recommended === "mudra" ? ctx.figures : undefined;
  const rs = (n: number) => formatInr(toPaise(n));
  return [
    ...(f
      ? [
          {
            id: "loan_amount",
      keys: ["how much loan", "kitna loan", "loan amount", "bank give", "bank lend", "own", "myself", "कितना लोन", "लोन कितना", "अपना", "हिस्सा"],
            text: {
              hi: `आपकी योजना में ${rs(f.projectCost)} की लागत पर आपका हिस्सा ${rs(f.ownContribution)} है और बैंक ${rs(f.loan)} का लोन देगा; किस्त लगभग ${rs(f.emi)} महीना।`,
              en: `For your project cost of ${rs(f.projectCost)}, your share is ${rs(f.ownContribution)} and the bank lends ${rs(f.loan)}, with an instalment of about ${rs(f.emi)} a month.`,
            },
            param: "mudra.own_contribution_rate",
          },
        ]
      : []),
    {
      id: "loan_limits",
      keys: ["limit", "max", "maximum", "how much loan", "kitna loan", "कितना लोन", "लोन कितना", "shishu", "kishor", "kishore", "tarun", "सीमा", "शिशु", "किशोर", "तरुण"],
      text: {
        hi: `मुद्रा में शिशु लोन ${r("shishu")} तक, किशोर ${r("kishore")} तक और तरुण ${r("tarun")} तक होता है।`,
        en: `Under Mudra, Shishu loans go up to ${r("shishu")}, Kishor up to ${r("kishore")} and Tarun up to ${r("tarun")}.`,
      },
      param: "mudra.categories.kishore.max_loan",
    },
    {
      id: "collateral",
      keys: ["collateral", "guarantee", "guarantor", "mortgage", "security", "pledge", "girvi", "zamanat", "गिरवी", "गारंटी", "ज़मानत", "जमानत"],
      text: {
        hi: `${r2} तक के मुद्रा लोन पर बैंक को गिरवी रखने के लिए कुछ नहीं माँगना चाहिए। माँगे तो उसी बैंक के बड़े अधिकारी से शिकायत कर सकती हैं।`,
        en: `For Mudra loans up to ${r2} the bank should not ask you to pledge anything. If it does, you can complain to that bank's senior office.`,
      },
      param: "mudra.collateral_free_max_loan",
    },
    {
      id: "subsidy",
      keys: ["subsid", "grant", "सब्सिडी", "अनुदान"],
      text: { hi: "मुद्रा एक लोन योजना है; इसमें पूँजी सब्सिडी नहीं मिलती।", en: "Mudra is a loan scheme; it has no capital subsidy." },
      param: "mudra.subsidy_rate",
    },
  ];
}

const factsOf = (scheme: SchemeId, ctx: AskContext): Fact[] => (scheme === "pmegp" ? pmegpFacts(ctx) : scheme === "mudra" ? mudraFacts(ctx) : []);
/** A Latin key matches the start of a word ("subsid" finds "subsidies", "pati" does not find "occupation"). */
const has = (question: string, k: string) => any(question, [k]) || (k.length >= 4 && norm(question).includes(/^[a-z]/.test(k) ? ` ${k}` : k));
const matching = (facts: Fact[], question: string) => facts.filter((f) => f.keys.some((k) => has(question, k)));
const mainFacts = (facts: Fact[]) => facts.filter((x) => x.id !== "subsidy_when").slice(0, 3);

export interface CheckedFacts {
  text: Record<Lang, string>;
  /** Pages of the official document these rules were compared with. */
  pages: number[];
}

/** The facts about a scheme that were compared with its official document. */
const checkedOf = (scheme: SchemeId, ctx: AskContext) => factsOf(scheme, ctx).filter((f) => getConfig().checked(f.param));
/** A short follow-up about the last question ("when will it come?"). */
const FOLLOW_UP = ["when", "kab", "how long", "कब"];

/**
 * Rules that were compared with the loaded official document, worked out for her ("₹34,000", not only "25%").
 * Null when her words do not name one of them (then the AI may pick one, see `factsByIds`).
 */
export function checkedFacts(question: string, scheme: SchemeId, ctx: AskContext): CheckedFacts | null {
  const facts = checkedOf(scheme, ctx);
  const matched = matching(facts, question);
  if (matched.length) return asAnswer(matched);
  if (any(question, SUGGESTED) || any(question, THIS_SCHEME)) return asAnswer(mainFacts(facts));
  const last = ctx.history.at(-1);
  if (last && norm(question).split(" ").length <= 9 && any(question, FOLLOW_UP) && matching(facts, last.q).some((f) => f.id === "subsidy")) return asAnswer(facts.filter((f) => f.id === "subsidy_when"));
  return null;
}

/** What each rule answers, for the AI that picks one. */
const ABOUT: Record<string, string> = {
  subsidy: "how much subsidy or free money she gets",
  subsidy_when: "when the subsidy comes, why it is held by the bank",
  own_share: "how much she must put in herself",
  loan_amount: "how much the bank lends her and the instalment",
  project_limit: "the biggest project allowed",
  loan_limits: "the biggest loan in each Mudra category",
  age: "age limits",
  training: "EDP training",
  family: "whether husband, wife or family can also apply",
  collateral: "whether the bank takes property, gold, jewellery or a guarantor",
  repayment_time: "how many years to repay",
  waiting_time: "how long approval takes",
  rejected: "refusal of the application and complaints",
  cannot_pay: "missing instalments, a loan waiver, what happens if the business fails",
  documents: "which papers she needs",
  land: "land, shed or rent in the project cost",
  how_to_apply: "where and how to apply",
  aadhaar: "Aadhaar",
  existing_business: "a business that is already running",
  interest: "the interest rate",
};
/** The rules the AI may choose from, and the chosen facts (at most two). */
export const ruleList = (scheme: SchemeId, ctx: AskContext) => checkedOf(scheme, ctx).map((f) => `${f.id}: ${ABOUT[f.id] ?? f.id}`);
export const factsByIds = (ids: string[], scheme: SchemeId, ctx: AskContext) => asAnswer(checkedOf(scheme, ctx).filter((f) => ids.includes(f.id)).slice(0, 2));

function asAnswer(use: Fact[]): CheckedFacts | null {
  if (!use.length) return null;
  const join = (l: Lang) => use.map((f) => f.text[l]).join(" ");
  const pages = use.flatMap((f) => getConfig().checked(f.param)!.page ?? []);
  return { text: { hi: join("hi"), en: join("en") }, pages: [...new Set(pages)].sort((a, b) => a - b) };
}

export interface SettingsAnswer {
  found: boolean;
  answer: string;
  sources: string[];
}

/**
 * The scheme's official document is not loaded: answer from schemes.yaml, saying where it comes from, or say the
 * guideline is not loaded. Never about another scheme.
 */
export function settingsAnswer(question: string, scheme: SchemeId, ctx: AskContext, lang: Lang): SettingsAnswer {
  const facts = factsOf(scheme, ctx);
  const name = SCHEME_NAME[scheme][lang];
  const notLoaded =
    lang === "hi"
      ? `${name} का सरकारी दिशानिर्देश अभी लोड नहीं है, इसलिए पक्की जानकारी के लिए DIC कार्यालय या बैंक शाखा से पूछें।`
      : `The official ${name} guideline is not loaded yet, so please confirm with the DIC office or your bank branch.`;
  if (!facts.length) return { found: false, answer: notLoaded, sources: [] };
  const matched = matching(facts, question);
  // a general question ("tell me about the scheme you suggested") gets the main facts
  const use = matched.length ? matched : mainFacts(facts);
  return {
    found: true,
    answer: `${SETTINGS_LABEL[use.every((f) => getConfig().leaf(f.param).verified) ? "rule" : "assumption"][lang]}: ${use.map((f) => f.text[lang]).join(" ")} ${notLoaded}`,
    sources: [...new Set(use.map((f) => getConfig().source(f.param)))],
  };
}
