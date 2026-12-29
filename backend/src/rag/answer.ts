/**
 * Scheme Q&A grounded in retrieved guideline text (rule 2: no invented scheme rules).
 *  1. Hard-coded eligibility checks from schemes.yaml run first (in code, via the engine).
 *  2. Retrieve top chunks. Below the relevance threshold -> "not found, ask the DIC".
 *  3. The LLM answers in Hindi using only those chunks, must quote them, and may only use
 *     numbers that appear in them. Otherwise an extractive answer (a direct quote) is used.
 *  4. Every answer carries citations: document, section, page.
 */
import { getConfig } from "../config/schemes.js";
import type { EligibilityCheck } from "../engine/types.js";
import type { Lang } from "../lib/lang.js";
import { extractNumbers } from "../lib/hindiNumbers.js";
import { generateChecked } from "../llm/checked.js";
import { registerMock } from "../llm/mock.js";
import type { LLMProvider } from "../llm/types.js";
import { type Embedder, normalizeForMatch } from "./embed.js";
import { type AskContext, docSchemeOf, resolveScheme, SCHEME_NAME, type SchemeId, SETTINGS_SOURCE, settingsAnswer, standaloneQuery } from "./context.js";
import { type Hit, keywordScore, type VectorStore } from "./store.js";

export { type AskContext, resolveScheme, standaloneQuery } from "./context.js";

/** One entry per document (a document is never listed twice); its matching sections and pages merged. */
export interface Citation {
  docId: string;
  docTitle: string;
  docTitleHi: string;
  /** The best-matching section (first of `sections`); null when the answer is not from a document. */
  section: string | null;
  sections: string[];
  page: number | null;
  pages: number[];
  sourceUrl: string;
  official: boolean;
}

export interface SchemeAnswer {
  found: boolean;
  lang: Lang;
  answer: string;
  /** True when the matching guideline text exists only in the other language (no verbatim quote shown). */
  crossLanguage: boolean;
  quotes: string[];
  citations: Citation[];
  eligibility: EligibilityCheck[] | null;
  usedFallback: boolean;
  /** The scheme the question was resolved to (null without her context). */
  scheme: SchemeId | null;
  /** guideline: quoted from an official document; settings: from schemes.yaml (unverified); none: not found. */
  source: "guideline" | "settings" | "none";
  /** The standalone query that was searched. */
  query: string;
}

/**
 * Relevance rules per embedder, tuned on the test fixture and the Mudra FAQ:
 *  - hash (lexical): blended score >= 0.2 and some keyword overlap.
 *  - MiniLM (multilingual, so Hindi questions match English text): cosine >= 0.35, or keyword
 *    overlap with blended score >= 0.3. Off-topic questions measured <= 0.27, on-topic >= 0.40.
 */
export function isRelevant(hit: Hit | undefined, embedderName: string): hit is Hit {
  if (!hit) return false;
  if (embedderName.startsWith("hash")) return hit.score >= 0.2 && hit.keywordScore > 0;
  return hit.vectorScore >= 0.35 || (hit.keywordScore > 0 && hit.score >= 0.3);
}

const devRatio = (t: string) => (t.match(/\p{Script=Devanagari}/gu) ?? []).length / Math.max(1, (t.match(/\p{L}/gu) ?? []).length);
/** Whether a sentence is written in `lang`'s script (Hindi: mostly Devanagari; English: no Devanagari). */
export const inScript = (s: string, lang: Lang) => (lang === "hi" ? devRatio(s) > 0.6 : devRatio(s) === 0 && /[A-Za-z]/.test(s));

export function bestSentences(question: string, text: string, n = 2, lang?: Lang): string[] {
  const sentences = text
    .replace(/\s+/g, " ")
    .split(/(?<=[.?!।])\s+|(?<=\?)(?=\S)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 15 && (!lang || inScript(s, lang)));
  const scored = sentences.map((s, i) => ({ s, i, k: keywordScore(question, s) }));
  const top = [...scored].sort((a, b) => b.k - a.k || a.i - b.i).slice(0, n);
  return top.sort((a, b) => a.i - b.i).map((x) => x.s);
}

/** Chunk text without its leading section heading (headings are labels, not quotable rules). */
export const bodyOf = (h: Hit): string =>
  h.chunk.text.startsWith(h.chunk.section) ? h.chunk.text.slice(h.chunk.section.length).trim() : h.chunk.text;

/** Citations for the hits, merged per document, best match first. */
export function citationsOf(hits: Hit[], titlesHi: Record<string, string>): Citation[] {
  const byDoc = new Map<string, Citation>();
  for (const h of hits) {
    const c = byDoc.get(h.chunk.docId);
    if (!c) {
      byDoc.set(h.chunk.docId, {
        docId: h.chunk.docId,
        docTitle: h.chunk.docTitle,
        docTitleHi: titlesHi[h.chunk.docId] ?? h.chunk.docTitle,
        section: h.chunk.section,
        sections: [h.chunk.section],
        page: h.chunk.page,
        pages: h.chunk.page === null ? [] : [h.chunk.page],
        sourceUrl: h.chunk.sourceUrl,
        official: h.chunk.official,
      });
      continue;
    }
    if (!c.sections.includes(h.chunk.section)) c.sections.push(h.chunk.section);
    if (h.chunk.page !== null && !c.pages.includes(h.chunk.page)) c.pages.push(h.chunk.page);
  }
  for (const c of byDoc.values()) c.pages.sort((a, b) => a - b);
  return [...byDoc.values()];
}

export function extractiveAnswer(quotes: string[], lang: Lang): string {
  return lang === "hi" ? `दिशानिर्देश में यह लिखा है: “${quotes.join(" ")}”` : `The guideline says: “${quotes.join(" ")}”`;
}

/** When the matching text is only in the other language and no checked translation is available. */
export const CROSS_LANGUAGE_NOTE = {
  hi: "इस सवाल से जुड़ी जानकारी दिशानिर्देश में मिली है, पर वह अंग्रेज़ी में है। नीचे दिया स्रोत देखें या DIC कार्यालय से पूछें।",
  en: "Related information is in the guideline, but only in Hindi. Please see the source below or ask the DIC office.",
} as const;

export const noAnswer = (lang: Lang) => getConfig().v<string>(lang === "hi" ? "retrieval.no_answer_hi" : "retrieval.no_answer_en");

/** True if the answer quotes at least 20 characters verbatim from the retrieved text. */
export function hasGroundedQuote(answer: string, chunks: string[]): boolean {
  const corpus = normalizeForMatch(chunks.join(" "));
  const quoted = answer.match(/[“"]([^”"]{20,})[”"]/g) ?? [];
  return quoted.some((q) => corpus.includes(normalizeForMatch(q.slice(1, -1)).slice(0, 200)));
}

registerMock("scheme.answer", (req) =>
  req.context.crossLanguage ? CROSS_LANGUAGE_NOTE[req.context.lang as Lang] : extractiveAnswer(req.context.quotes as string[], req.context.lang as Lang),
);

export async function answerQuestion(
  question: string,
  deps: {
    llm: LLMProvider;
    embedder: Embedder;
    store: VectorStore;
    lang: Lang;
    eligibility?: EligibilityCheck[] | null;
    k?: number;
    /** docId -> Hindi document title (from sources.yaml). */
    titlesHi?: Record<string, string>;
    /** Her profile, the scheme on her page and the last questions in the box. */
    context?: AskContext | null;
    /** Public link of each scheme's official source (for answers from settings). */
    schemeUrls?: Partial<Record<SchemeId, string>>;
  },
): Promise<SchemeAnswer> {
  const { lang } = deps;
  const titlesHi = deps.titlesHi ?? {};
  const eligibility = deps.eligibility ?? null;
  const ctx = deps.context ?? null;
  const scheme = ctx ? resolveScheme(question, ctx) : null;
  const query = ctx && scheme ? standaloneQuery(question, ctx, scheme) : question;
  // What is searched and quoted: the scheme's name + her question. Her profile goes to the answer prompt
  // instead (profile words like "woman applicant" would pull the search towards eligibility text).
  const searchText = scheme ? `${SCHEME_NAME[scheme].en} ${question}` : question;
  const base = { lang, eligibility, scheme, query, crossLanguage: false, quotes: [] as string[] };
  const nothing = (): SchemeAnswer => ({ ...base, found: false, answer: noAnswer(lang), citations: [], usedFallback: false, source: "none" });

  // Search only the documents of the scheme she is asking about; none loaded -> scheme settings.
  let docIds: string[] | undefined;
  if (ctx && scheme) {
    docIds = (await deps.store.docIds()).filter((d) => docSchemeOf(d) === scheme);
    if (!docIds.length) {
      const s = settingsAnswer(question, scheme, ctx, lang);
      const url = deps.schemeUrls?.[scheme] ?? "";
      const citations: Citation[] = s.sources.length
        ? // no document is loaded: never name a document section; say where the answer really comes from
          [{ docId: `settings:${scheme}`, docTitle: SETTINGS_SOURCE.en, docTitleHi: SETTINGS_SOURCE.hi, section: null, sections: [], page: null, pages: [], sourceUrl: url, official: false }]
        : [];
      return { ...base, found: s.found, answer: s.answer, citations, usedFallback: false, source: s.found ? "settings" : "none" };
    }
  }

  const [vector] = await deps.embedder.embed([searchText]);
  const hits = await deps.store.search(searchText, vector, deps.k ?? 4, docIds);
  const relevant = hits.filter((h) => isRelevant(h, deps.embedder.name));
  if (!relevant.length) return nothing();
  // Prefer a relevant extract that has text in her language; quote only sentences in that language.
  const sameScript = relevant.find((h) => bestSentences(searchText, bodyOf(h), 1, lang).length > 0);
  const crossLanguage = !sameScript;
  const ordered = sameScript ? [sameScript, ...relevant.filter((h) => h !== sameScript)] : relevant;
  const top = ordered.slice(0, 3);
  const quotes = sameScript ? bestSentences(searchText, bodyOf(sameScript), 2, lang) : [];
  const chunkTexts = top.map((h) => h.chunk.text);
  const allowedNumbers = chunkTexts.flatMap((t) => extractNumbers(t).map((s) => s.value));
  const context = top.map((h, i) => `[${i + 1}] ${h.chunk.docTitle} | ${h.chunk.section} | page ${h.chunk.page ?? "-"}\n${h.chunk.text}`).join("\n\n");
  const fallback = () => (crossLanguage ? CROSS_LANGUAGE_NOTE[lang] : extractiveAnswer(quotes, lang));

  const checked = await generateChecked({
    llm: deps.llm,
    lang,
    request: {
      task: "scheme.answer",
      system:
        "You answer questions about Indian government loan schemes for a first-time woman founder, in 2-4 simple sentences, " +
        "using ONLY the numbered guideline extracts. " +
        (crossLanguage
          ? "The extracts are in another language: explain faithfully what they say, in the required language. "
          : "Include at least one exact quote, copied word for word from the extracts in the required language, inside “double quotes”. ") +
        `If the extracts do not answer the question, reply exactly: "${noAnswer(lang)}" Never add rules, numbers or advice that are not in the extracts.`,
      prompt: `${ctx && scheme ? aboutHer(ctx, scheme) : ""}Guideline extracts:\n${context}\n\nQuestion: ${question}`,
      context: { question, quotes, crossLanguage },
    },
    allowed: allowedNumbers,
    validator: { smallIntMax: 3 },
    fallback,
    maxAttempts: 2,
  });
  let answer = checked.text;
  let usedFallback = checked.usedFallback;
  if (!usedFallback && !crossLanguage && answer !== noAnswer(lang) && !hasGroundedQuote(answer, chunkTexts)) {
    answer = fallback();
    usedFallback = true;
  }
  return { ...base, found: true, answer, crossLanguage, quotes, citations: citationsOf(top, titlesHi), usedFallback, source: "guideline" };
}

/** Her context for the answer prompt (the question may refer to it: "the scheme you suggested"). */
function aboutHer(ctx: AskContext, scheme: SchemeId): string {
  const p = ctx.profile;
  const lines = [
    `About her: ${p.businessType} business, ${p.area} area, ${p.gender === "female" ? "woman" : "applicant"}, ${p.socialCategory} category.`,
    `The scheme shown on her page: ${SCHEME_NAME[ctx.recommended].en}${ctx.mudraCategory ? ` (${ctx.mudraCategory})` : ""}; eligible: ${ctx.eligible.join(", ") || "not yet"}.`,
    `This question is about: ${SCHEME_NAME[scheme].en}. Answer about that scheme only.`,
    ...(ctx.history.length ? ["Earlier in this conversation:", ...ctx.history.map((h) => `Q: ${h.q}\nA: ${h.a}`)] : []),
  ];
  return `${lines.join("\n")}\n\n`;
}
