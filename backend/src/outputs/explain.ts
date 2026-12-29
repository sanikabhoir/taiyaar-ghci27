/**
 * Texts about the result, in Hindi (Devanagari) or English: the verdict explanation and the 60-90 second
 * spoken summary. The LLM may rephrase, but every number is checked against the engine (rule 1) and the
 * language is checked; rejected drafts are regenerated, then replaced by these deterministic templates.
 */
import type { ProjectFileDoc } from "../db/repositories.js";
import { unitFor } from "../config/data.js";
import { groupIndian } from "../engine/money.js";
import type { Lang } from "../lib/lang.js";
import { generateChecked } from "../llm/checked.js";
import { registerMock } from "../llm/mock.js";
import type { LLMProvider } from "../llm/types.js";
import { buildTodo } from "../services/checklist.js";
import { allowedNumbers, type KeyFacts, keyFacts } from "./facts.js";

/** Amounts are written with ₹ everywhere (pages and PDFs). Speech turns ₹ into "Rs" just before synthesis. */
const rs = (n: number) => `₹${groupIndian(n)}`;
/** Speech runs at roughly 2.2 words per second; 60-90 s is about 130-200 words. */
export const WORDS_PER_SECOND = 2.2;
export const SUMMARY_WORDS = { min: 125, max: 205 } as const;
export const wordCount = (t: string) => t.split(/\s+/).filter(Boolean).length;
export const estimateSeconds = (t: string) => Math.round(wordCount(t) / WORDS_PER_SECOND);
const tidy = (s: string) => s.replace(/\s+/g, " ").trim();
const num = (n: number) => (Number.isInteger(n) ? groupIndian(n) : String(n));
const units = (f: KeyFacts, n: number, lang: Lang) => unitFor(f.units, n, lang);

/**
 * Words a low-literacy founder should not have to know, and English written in Hindi letters. The bank's
 * PDF report keeps the technical figures; nothing she reads or hears uses these.
 */
export const JARGON: Record<Lang, RegExp> = {
  hi: /मोराटोरियम|यूनिट|डीएससीआर|DSCR|\bRs\b|गुना|कैश ?फ़?्लो/,
  en: /\bDSCR\b|moratorium|cash ?flow|times the (instalment|EMI)|\bRs\b/i,
};
export const jargonProblem = (text: string, lang: Lang): string | null => {
  const m = text.match(JARGON[lang]);
  if (!m) return null;
  return lang === "hi"
    ? `it uses the word "${m[0]}"; write plain Hindi (e.g. "शुरू के महीने सिर्फ़ ब्याज", "किस्त", "कपड़े", "₹")`
    : `it uses "${m[0]}"; write plain English (e.g. "you keep about ₹X a month", "for the first months you pay only interest", "₹")`;
};

/** Greeting with her name exactly as she typed it (added by code, so the model can never re-spell it). */
const hello = (f: KeyFacts, lang: Lang) => (f.name ? (lang === "hi" ? `${f.name} जी, ` : `${f.name}, `) : "");

/** "You can pay it comfortably" only when what she keeps is well above the instalment (bank's average norm). */
const comfortable = (f: KeyFacts) => f.instalmentComfort === "comfortable";

function keepLine(f: KeyFacts, lang: Lang): string {
  if (f.monthlySurplus < 0)
    return lang === "hi"
      ? `महीने का ख़र्च कमाई से लगभग ${rs(-f.monthlySurplus)} ज़्यादा है, इसलिए ${rs(f.emi)} की किस्त के लिए पैसे नहीं बचते।`
      : `Your costs are about ${rs(-f.monthlySurplus)} a month more than your earnings, so nothing is left for the instalment of ${rs(f.emi)}.`;
  if (f.instalmentComfort === "short")
    return lang === "hi"
      ? `सारे ख़र्च निकालकर हर महीने लगभग ${rs(f.monthlySurplus)} बचते हैं। किस्त ${rs(f.emi)} की है, यानी बचत से ज़्यादा।`
      : `After all costs you keep about ${rs(f.monthlySurplus)} a month. The instalment is ${rs(f.emi)}, which is more than that.`;
  if (lang === "hi")
    return `सारे ख़र्च निकालकर हर महीने लगभग ${rs(f.monthlySurplus)} बचते हैं। आपकी किस्त ${rs(f.emi)} है, इसलिए ${comfortable(f) ? "आप इसे आराम से भर सकती हैं" : "आप इसे भर सकती हैं, पर ध्यान से चलाना होगा"}।`;
  return `After all costs you keep about ${rs(f.monthlySurplus)} a month. Your instalment is ${rs(f.emi)}, so ${comfortable(f) ? "you can pay it comfortably" : "you can pay it, but money will be tight"}.`;
}

function riskLine(f: KeyFacts, lang: Lang): string {
  const r = f.risks[0];
  if (!r) return "";
  return lang === "hi" ? `जोखिम यह है: ${r.textHi} ${r.fixHi}` : `The risk: ${r.textEn.replace(/^If/, "if")} ${r.fixEn}`;
}

/** The verdict paragraph without the greeting (the greeting is added by code). */
export function verdictBody(f: KeyFacts, lang: Lang, withRisk = true): string {
  const top = f.reasons[0];
  const two = f.reasons.slice(0, 2);
  if (lang === "hi") {
    if (f.verdict === "READY")
      return tidy(
        `${f.schemeHi} में ${rs(f.loan)} के लोन के लिए आपकी योजना तैयार है${f.risks.length ? ", पर एक जोखिम है" : ""}। ${keepLine(f, "hi")} ` +
          `बिक्री ${f.salesDropPct}% गिर जाए, तब भी किस्त भर जाएगी। ${withRisk ? riskLine(f, "hi") : ""}`,
      );
    if (f.verdict === "READY_WITH_SMALLER_LOAN")
      return tidy(
        `${rs(f.fullLoan)} का लोन अभी भारी पड़ेगा। ${top ? top.textHi : ""} ` +
          `छोटा लोन सुरक्षित है: ${f.planChoice === "suggested" ? rs(f.loan) : "छोटी योजना देखें"}। ${top ? top.fixHi : ""}`,
      );
    return tidy(`अभी लोन लेना सुरक्षित नहीं है। ${two.map((r) => r.textHi).join(" ")} क्या करें: ${two.map((r) => r.fixHi).join(" ")}`);
  }
  if (f.verdict === "READY")
    return tidy(
      `your plan is ready for a ${f.scheme} loan of ${rs(f.loan)}${f.risks.length ? ", with one risk" : ""}. ${keepLine(f, "en")} ` +
        `Even if sales fall by ${f.salesDropPct}%, you can still pay it. ${withRisk ? riskLine(f, "en") : ""}`,
    );
  if (f.verdict === "READY_WITH_SMALLER_LOAN")
    return tidy(
      `a loan of ${rs(f.fullLoan)} would be too heavy right now. ${top ? top.textEn : ""} ` +
        `A smaller loan is safe: ${f.planChoice === "suggested" ? rs(f.loan) : "see the smaller plan"}. ${top ? top.fixEn : ""}`,
    );
  return tidy(`taking a loan is not safe yet. ${two.map((r) => r.textEn).join(" ")} What to do: ${two.map((r) => r.fixEn).join(" ")}`);
}

/** Greeting + body; English starts with a capital when there is no name. */
function withHello(f: KeyFacts, lang: Lang, body: string): string {
  const h = hello(f, lang);
  // "Sunita, your plan", not "Sunita, Your plan"
  if (lang === "en" && h) return h + body.replace(/^(Your|You|The|This|A|An|Taking|After|Right)\b/, (w) => w.toLowerCase());
  if (lang === "en" && !h) return body.charAt(0).toUpperCase() + body.slice(1);
  return h + body;
}

export function verdictTemplate(f: KeyFacts, lang: Lang): string {
  return withHello(f, lang, verdictBody(f, lang));
}

/** The summary without the greeting line. */
export function summaryBody(f: KeyFacts, todoWhere: string[], lang: Lang): string {
  const p: string[] = [];
  if (lang === "hi") {
    p.push("यह आपकी लोन फ़ाइल का सार है।");
    p.push(`आपका काम है ${f.business.hi}, और तैयार आपके लिए ${f.schemeHi} योजना सुझाता है।`);
    p.push(`परियोजना की लागत ${rs(f.projectCost)} है: ${rs(f.ownContribution)} आपका हिस्सा है, और ${rs(f.loan)} बैंक का लोन।`);
    if (f.subsidy > 0)
      p.push(`${rs(f.subsidy)} की सरकारी सहायता बैंक ${f.subsidyLockInYears} साल तक अपने पास रखेगा, फिर उसे आपके लोन में से घटा देगा; तब लोन लगभग ${rs(f.effectiveLoan)} रह जाएगा।`);
    if (f.moratoriumMonths > 0) p.push(`शुरू के ${f.moratoriumMonths} महीने सिर्फ़ ब्याज भरना है, लगभग ${rs(f.moratoriumPayment)} महीना।`);
    p.push(`फिर किस्त ${rs(f.emi)} महीना, कुल ${f.tenureMonths} महीने तक।`);
    if (f.breakEvenUnitsPerDay !== null && f.unitsNeededPerDay !== null)
      p.push(`ख़र्च निकालने के लिए रोज़ लगभग ${num(f.breakEvenUnitsPerDay)} ${units(f, f.breakEvenUnitsPerDay, "hi")} चाहिए; किस्त भी भरने के लिए रोज़ कम से कम ${f.unitsNeededPerDay}। आपका अंदाज़ा रोज़ ${num(f.unitsPerDay)} ${units(f, f.unitsPerDay, "hi")} का है।`);
    p.push(keepLine(f, "hi"));
    p.push(f.stressCoversEmi ? `अगर बिक्री ${f.salesDropPct}% गिर जाए, तब भी किस्त भर जाएगी।` : `अगर बिक्री ${f.salesDropPct}% गिर जाए, तो हर महीने ${rs(f.stressShortfall)} कम पड़ेंगे।`);
    p.push(f.delayCanPay ? `${f.delayMonths} महीने की देरी भी संभल जाएगी।` : `काम ${f.delayMonths} महीने देर से शुरू हो, तो पैसे कम पड़ सकते हैं।`);
    if (f.verdict === "READY") p.push(f.risks.length ? "तैयार की जाँच में आपकी फ़ाइल तैयार है, पर ऊपर वाला एक जोखिम ध्यान में रखें।" : "तैयार की जाँच में आपकी फ़ाइल तैयार है।");
    else if (f.verdict === "READY_WITH_SMALLER_LOAN") p.push(`तैयार की सलाह है कि ${rs(f.fullLoan)} की जगह छोटा लोन लीजिए।`);
    else p.push(`अभी लोन लेना सुरक्षित नहीं है। ${f.reasons[0]?.fixHi ?? ""}`);
    if (todoWhere.length) p.push(`अगला काम: ${todoWhere[0]}।`);
    p.push("आख़िरी फ़ैसला बैंक और DIC का होगा। शुभकामनाएँ!");
    return tidy(p.join(" "));
  }
  p.push("This is a summary of your loan file.");
  p.push(`Your business is a ${f.business.en.toLowerCase()}, and Taiyaar recommends the ${f.scheme} scheme for you.`);
  p.push(`The project costs ${rs(f.projectCost)}: ${rs(f.ownContribution)} is your share, and the bank lends ${rs(f.loan)}.`);
  if (f.subsidy > 0)
    p.push(`Government support of ${rs(f.subsidy)} is kept by the bank for ${f.subsidyLockInYears} years and then taken off your loan, so the loan becomes about ${rs(f.effectiveLoan)}.`);
  if (f.moratoriumMonths > 0) p.push(`For the first ${f.moratoriumMonths} months you pay only the interest, about ${rs(f.moratoriumPayment)} a month.`);
  p.push(`Then the instalment is ${rs(f.emi)} a month; ${f.tenureMonths} months in all.`);
  if (f.breakEvenUnitsPerDay !== null && f.unitsNeededPerDay !== null)
    p.push(`To cover your costs you need about ${num(f.breakEvenUnitsPerDay)} ${units(f, f.breakEvenUnitsPerDay, "en")} a day; to also pay the instalment, at least ${f.unitsNeededPerDay}. You expect ${num(f.unitsPerDay)} ${units(f, f.unitsPerDay, "en")} a day.`);
  p.push(keepLine(f, "en"));
  p.push(f.stressCoversEmi ? `If sales fall by ${f.salesDropPct}%, the instalment can still be paid.` : `If sales fall by ${f.salesDropPct}%, you would be short by ${rs(f.stressShortfall)} every month.`);
  p.push(f.delayCanPay ? `A ${f.delayMonths}-month late start is also covered.` : `If work starts ${f.delayMonths} months late, money may run short.`);
  if (f.verdict === "READY") p.push(f.risks.length ? "Taiyaar's check finds your file ready, with the one risk above." : "Taiyaar's check finds your file ready.");
  else if (f.verdict === "READY_WITH_SMALLER_LOAN") p.push(`Taiyaar suggests a smaller loan instead of ${rs(f.fullLoan)}.`);
  else p.push(`Taking a loan is not safe yet. ${f.reasons[0]?.fixEn ?? ""}`);
  if (todoWhere.length) p.push(`Next step: ${todoWhere[0]}.`);
  p.push("The final decision is made by the bank and the DIC. Best wishes!");
  return tidy(p.join(" "));
}

const summaryHello = (f: KeyFacts, lang: Lang) => (lang === "hi" ? `नमस्ते${f.name ? ` ${f.name} जी` : ""}।` : `Hello${f.name ? ` ${f.name}` : ""}.`);

export function summaryTemplate(f: KeyFacts, todoWhere: string[], lang: Lang): string {
  return `${summaryHello(f, lang)} ${summaryBody(f, todoWhere, lang)}`;
}

registerMock("verdict.explain", (req) => String(req.context.template));
registerMock("summary.audio", (req) => String(req.context.template));

/** The verdict in words (the model must never see or repeat the internal code). */
const VERDICT_WORDS = {
  READY: { hi: "लोन के लिए तैयार", en: "ready for the loan" },
  READY_WITH_SMALLER_LOAN: { hi: "छोटे लोन के साथ तैयार", en: "ready with a smaller loan" },
  NOT_YET: { hi: "अभी तैयार नहीं", en: "not ready yet" },
} as const;

const factsForPrompt = (f: KeyFacts, lang: Lang) =>
  JSON.stringify({
    ...f,
    // her name is added by code exactly as she typed it; technical ratios stay in the bank's PDF
    name: undefined,
    dscrMin: undefined,
    dscrAvg: undefined,
    // The late start is told by code, word for word: a rephrased comparison of its amounts can be wrong
    // even when each amount is right.
    delayDue: undefined,
    delayBuffer: undefined,
    delayKeptForMaterial: undefined,
    workingCapital: undefined,
    units: { one: f.units.one[lang], many: f.units.many[lang] },
    risks: undefined,
    business: f.business[lang],
    verdict: VERDICT_WORDS[f.verdict][lang],
    scheme: lang === "hi" ? f.schemeHi : f.scheme,
    schemeHi: undefined,
    reasons: f.reasons.map((r) => (lang === "hi" ? { text: r.textHi, fix: r.fixHi } : { text: r.textEn, fix: r.fixEn })),
    eligibilityFailed: f.eligibilityFailed.map((c) => (lang === "hi" ? c.messageHi : c.messageEn)),
  });

/** Proper nouns she typed herself, allowed as written in either language. */
export const namesOf = (file: ProjectFileDoc) => [file.profile.name, file.profile.location].filter(Boolean);

const PLAIN_RULES =
  "Write for someone who has never taken a loan: no words like DSCR, moratorium, cash flow or 'times the instalment'; " +
  "say what she keeps each month and whether she can pay the instalment. Write '₹' before amounts with Indian digit grouping (₹3,71,400). " +
  "Do NOT write her name or any greeting: the greeting with her name is added before your text.";

export async function explainVerdict(llm: LLMProvider, file: ProjectFileDoc, lang: Lang) {
  const f = keyFacts(file);
  const body = verdictBody(f, lang, false);
  const risk = f.verdict === "READY" ? riskLine(f, lang) : "";
  const out = await generateChecked({
    llm,
    lang,
    names: namesOf(file),
    request: {
      task: "verdict.explain",
      system:
        "You explain a loan-readiness result to a first-time woman founder in a small town. Write 2-4 short, simple sentences, " +
        "warm and direct. Use ONLY numbers present in the JSON, copied exactly, written in digits. Never calculate anything. " +
        "Never compare two amounts yourself. " + (risk ? "Do not describe any risk: it is added after your text. " : "") + PLAIN_RULES,
      prompt: `Result JSON:\n${factsForPrompt(f, lang)}\n\nExample of the expected content (you may rephrase):\n${body}`,
      context: { template: body },
    },
    allowed: allowedNumbers(file),
    fallback: () => body,
    accept: (t) => plainCheck(t, lang, file),
  });
  return { ...out, text: withHello(f, lang, `${out.text} ${risk}`.trim()) };
}

/** A draft must use plain words and must not write her name (in any script): code adds it as typed. */
function plainCheck(t: string, lang: Lang, file: ProjectFileDoc): string | null {
  const j = jargonProblem(t, lang);
  if (j) return j;
  const name = file.profile.name.trim();
  if (name && t.includes(name)) return "it writes her name; leave the name out (it is added before your text)";
  if (lang === "hi" && name && /[A-Za-z]/.test(name) && /जी[,।]/.test(t.slice(0, 40))) return "it starts with a greeting; leave the greeting out";
  return null;
}

const todoWhere = (file: ProjectFileDoc, lang: Lang) => buildTodo(file.input, file.result).map((t) => (lang === "hi" ? t.whereHi : t.whereEn));

/** The text built from the engine's numbers alone: shown at once while the LLM text is not ready. */
export const templateText = (file: ProjectFileDoc, lang: Lang, kind: "verdict" | "summary"): string =>
  kind === "verdict" ? verdictTemplate(keyFacts(file), lang) : summaryTemplate(keyFacts(file), todoWhere(file, lang), lang);

export async function audioSummary(llm: LLMProvider, file: ProjectFileDoc, lang: Lang) {
  const f = keyFacts(file);
  const todo = todoWhere(file, lang);
  const template = summaryBody(f, todo, lang);
  const greet = summaryHello(f, lang);
  const out = await generateChecked({
    llm,
    lang,
    names: namesOf(file),
    request: {
      task: "summary.audio",
      system:
        "You write a spoken summary (60-90 seconds, 125-185 words) of a loan file for a first-time woman founder. Short, simple " +
        "sentences, no lists or symbols except '₹' and '%'. Use ONLY numbers present in the JSON, copied exactly, written in " +
        "digits. Never calculate anything. Say that the subsidy is kept by the bank and adjusted against the loan later, if there is one. " +
        "End by saying the bank and the DIC make the final decision. " + PLAIN_RULES,
      prompt: `File JSON:\n${factsForPrompt(f, lang)}\n\nNext steps: ${todo.join("; ")}\n\nExample of the expected content (rephrase if you like):\n${template}`,
      context: { template },
    },
    allowed: allowedNumbers(file),
    fallback: () => template,
    accept: (t) => {
      const n = wordCount(`${greet} ${t}`);
      if (n < SUMMARY_WORDS.min || n > SUMMARY_WORDS.max) return `it has ${n} words; it must have ${SUMMARY_WORDS.min}-${SUMMARY_WORDS.max} words`;
      return plainCheck(t, lang, file);
    },
  });
  const text = `${greet} ${out.text}`;
  return { ...out, text, words: wordCount(text), estSeconds: estimateSeconds(text) };
}
