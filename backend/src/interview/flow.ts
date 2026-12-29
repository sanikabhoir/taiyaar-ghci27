/**
 * Interview state machine (the chat way to register a business). Asks one question at a time for the
 * next missing or low-confidence field; every number is read back and stored only after the founder
 * says yes. Taiyaar's messages are kept in both languages, so switching language never mixes the chat.
 * Simple answers (yes/no, numbers, category names, "not needed") are read by rules; the LLM is used only for
 * free-form text, and is cross-checked by the rule-based parser.
 */
import { z } from "zod";
import type { BenchmarkFile } from "../config/data.js";
import type { BusinessType, ProjectInputRaw } from "../engine/types.js";
import { extractNumbers, parseYesNo } from "../lib/hindiNumbers.js";
import type { Lang } from "../lib/lang.js";
import type { LLMProvider } from "../llm/types.js";
import { type Bi, bothLangs, type FieldDef, FIELDS, fieldDef, readback, withUnit } from "./fields.js";
import { formatInr, groupIndian, toPaise } from "../engine/money.js";
import { describeWork } from "./describeWork.js";
import { passedClass8 } from "./education.js";
import { amountPairs, type Pair } from "./pairs.js";
import { clearNo, type Extraction, extractFacts, type Facts, looksLikeQuestion, MIN_ITEM_PRICE, quickExtract, ruleExtract, saysListDone, saysNone, saysSkip } from "./ruleExtract.js";
import { readSentence, SPOKEN_AMOUNTS } from "./understand.js";

export const MIN_CONFIDENCE = 0.6;

export interface FieldValue {
  value: string | number | boolean;
  confidence: number;
  confirmed: boolean;
}

export type TranscriptEntry = { role: "taiyaar"; text: Bi; field?: string } | { role: "founder"; text: string; field?: string };

export interface InterviewState {
  version: 2;
  values: Record<string, FieldValue>;
  extraItems: Array<{ name: string; amount: number }>;
  extraDone: boolean;
  /** A number waiting for her yes. `items`: several amounts from one message, read back together. */
  pending: { field: string; value: number; name?: string; items?: Pair[] } | null;
  current: string | null;
  attempts: Record<string, number>;
  done: boolean;
  transcript: TranscriptEntry[];
  /** Questions she chose to skip in the chat (required ones are then asked for in the form). */
  skipped?: string[];
  /** The field for which "skip this question, or use the form" was offered. */
  offer?: string | null;
}

export interface Reply {
  text: Bi;
  field: string | null;
  kind: "question" | "readback" | "clarify" | "choice" | "form" | "done";
  expects: "answer" | "yesno" | "choice" | "none";
  /** The form input for this field (id "f-<formField>"), for "fill this in the form". */
  formField?: string;
}

export type BenchmarkLookup = (t: BusinessType) => BenchmarkFile;

export const ExtractionSchema = z.object({
  value: z.union([z.string(), z.number(), z.boolean(), z.null()]),
  confidence: z.number().min(0).max(1),
  name: z.string().optional(),
});

export function newState(): InterviewState {
  return { version: 2, values: {}, extraItems: [], extraDone: false, pending: null, current: null, attempts: {}, done: false, transcript: [], skipped: [], offer: null };
}

const has = (s: InterviewState, id: string) => s.values[id]?.confirmed === true;

/** Ordered list of concrete field ids for this state (equipment items depend on the business type). */
export function fieldOrder(state: InterviewState, bench: BenchmarkLookup): string[] {
  const ids: string[] = [];
  for (const f of FIELDS) {
    if (f.id === "capex") {
      const bt = state.values.business_type?.value as BusinessType | undefined;
      if (bt) for (const item of bench(bt).standard_capex_items) ids.push(`capex.${item.id}`);
    } else ids.push(f.id);
  }
  return ids;
}

export function nextField(state: InterviewState, bench: BenchmarkLookup): string | null {
  const skipped = new Set(state.skipped ?? []);
  for (const id of fieldOrder(state, bench)) {
    if (id === "capex_extra") {
      if (!state.extraDone) return id;
    } else if (!has(state, id) && !skipped.has(id)) return id;
  }
  return null;
}

/** Without these the business plan cannot be worked out (the others have safe defaults). */
// (no "scheme": Taiyaar recommends the scheme from her numbers; she is never asked to choose)
export const REQUIRED_FIELDS = ["name", "business_type", "area", "is_woman", "age", "price_per_unit", "raw_material_per_unit", "daily_capacity", "expected_units_per_day"];

/** Required answers still missing (e.g. skipped in the chat). */
export const missingRequired = (state: InterviewState) => REQUIRED_FIELDS.filter((id) => !has(state, id));

/** Questions settled, out of every question the chat asks: moves with each saved answer, full exactly when the details are complete. */
export function progressOf(state: InterviewState, bench: BenchmarkLookup) {
  const skipped = new Set(state.skipped ?? []);
  const settled = (id: string) => (id === "capex_extra" ? state.extraDone : has(state, id) || (skipped.has(id) && !REQUIRED_FIELDS.includes(id)));
  // before the business is known its equipment questions are counted with any type's list (all have the same number)
  const ids = fieldOrder(state, bench);
  const total = state.values.business_type ? ids.length : ids.length + bench("tailoring").standard_capex_items.length;
  return { answered: state.done ? total : ids.filter(settled).length, total };
}

/** Every question answered or skipped, and nothing required is missing. */
export const isComplete = (state: InterviewState, bench: BenchmarkLookup) => nextField(state, bench) === null && missingRequired(state).length === 0;

/** The registration-form input for an interview field ("f-" + this). */
export const formFieldOf = (id: string) => (id === "capex_extra" ? "extraItems" : id.startsWith("capex.") ? id : id.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase()));

/** Extra items that are real (old saved chats could hold a ₹0 or "false" item from the list-loop bug). */
export const realItems = (state: InterviewState) => state.extraItems.filter((i) => typeof i.amount === "number" && Number.isFinite(i.amount) && i.amount > 0);

function unitOf(state: InterviewState, bench: BenchmarkLookup): Bi {
  const bt = state.values.business_type?.value as BusinessType | undefined;
  return bt ? bench(bt).unit_label : { hi: "नग", en: "unit" };
}

function unitsOf(state: InterviewState, bench: BenchmarkLookup): Bi {
  const bt = state.values.business_type?.value as BusinessType | undefined;
  return bt ? (bench(bt).unit_plural ?? bench(bt).unit_label) : { hi: "नग", en: "units" };
}

function itemOf(id: string, state: InterviewState, bench: BenchmarkLookup): Bi {
  const bt = state.values.business_type?.value as BusinessType;
  const item = bench(bt).standard_capex_items.find((i) => `capex.${i.id}` === id);
  return item ? { hi: item.hi, en: item.en } : { hi: id, en: id };
}

/** Name of an item she added, only in the screen's script (no mixed Hindi/English lines). */
function itemName(name: string, n: number, lang: Lang): string {
  const dev = /[\u0900-\u097F]/.test(name);
  const lat = /[A-Za-z]/.test(name);
  if (lang === "hi") return dev && !lat ? name : `सामान ${n}`;
  return name && !dev ? name : `item ${n}`;
}

/** "Added so far: Embroidery Machine ₹50,000, Steam Iron ₹2,000 (total ₹52,000). " */
export function addedSoFar(state: InterviewState): Bi {
  const items = realItems(state);
  if (!items.length) return EMPTY;
  const total = formatInr(toPaise(items.reduce((a, i) => a + i.amount, 0)));
  return bothLangs((lang) => {
    const list = items.map((i, k) => `${itemName(i.name, k + 1, lang)} ${formatInr(toPaise(i.amount))}`).join(", ");
    return lang === "hi" ? `अब तक जोड़ा गया सामान: ${list} (कुल ${total})। ` : `Added so far: ${list} (total ${total}). `;
  });
}

/** Short name of what a field asks for, e.g. "age", "the sewing machines". */
function labelOf(id: string, state: InterviewState, bench: BenchmarkLookup): Bi {
  if (id.startsWith("capex.")) {
    const it = itemOf(id, state, bench);
    return { hi: it.hi, en: it.en.toLowerCase() };
  }
  const unit = unitOf(state, bench);
  const units = unitsOf(state, bench);
  const l = fieldDef(id).label;
  return bothLangs((lang) => withUnit(l[lang], unit[lang], units[lang]));
}

export function templateQuestion(id: string, state: InterviewState, bench: BenchmarkLookup): Bi {
  if (id === "capex_extra" && realItems(state).length) return join(addedSoFar(state), MSG.nextItem);
  const def = fieldDef(id);
  const unit = unitOf(state, bench);
  const units = unitsOf(state, bench);
  return bothLangs((lang) => {
    let q = withUnit(def.question[lang], unit[lang], units[lang]);
    if (id.startsWith("capex.")) q = q.replace("{item}", lang === "en" ? itemOf(id, state, bench).en.toLowerCase() : itemOf(id, state, bench).hi);
    return q;
  });
}

const join = (a: Bi, b: Bi): Bi => ({ hi: `${a.hi}${b.hi}`.trim(), en: `${a.en}${b.en}`.trim() });
const EMPTY: Bi = { hi: "", en: "" };
const MSG = {
  done: { hi: "शुक्रिया! आपकी सारी जानकारी मिल गई। अब मैं आपके कारोबार का हिसाब लगाती हूँ।", en: "Thank you! I have all your details. Now I will work out your business plan." },
  welcomeBack: { hi: "वापस आने का शुक्रिया! ", en: "Welcome back! " },
  alreadyDone: { hi: "आपकी जानकारी पूरी हो चुकी है।", en: "Your details are complete." },
  ok: { hi: "ठीक है। ", en: "Okay. " },
  gotIt: { hi: "अच्छा। ", en: "Got it. " },
  again: { hi: "कोई बात नहीं, दोबारा बताइए। ", en: "No problem, please tell me again. " },
  yesNoOnly: { hi: "कृपया सिर्फ़ हाँ या नहीं कहिए। ", en: "Please just say yes or no. " },
  notUnderstood: { hi: "माफ़ कीजिए, मैं ठीक से समझ नहीं पाई।", en: "Sorry, I did not quite understand." },
  listDone: { hi: "ठीक है, सामान की सूची पूरी हुई। ", en: "Okay, the equipment list is complete. " },
  notNeeded: { hi: "ठीक है, यह नहीं चाहिए। ", en: "Okay, not needed. " },
  noCost: { hi: "ठीक है, इसका कोई ख़र्च नहीं। ", en: "Okay, no cost for this. " },
  nextItem: { hi: "कुछ और मशीन या सामान जोड़ना है? नाम और दाम बताइए, या 'नहीं' कहिए।", en: "Any other machine or equipment to add? Tell me its name and price, or say 'no'." },
  zeroItem: {
    hi: "मशीन या सामान का दाम ₹0 नहीं हो सकता। कृपया असली दाम बताइए, या 'नहीं' कहिए।",
    en: "A machine or item cannot cost ₹0. Please tell me the real price, or say 'no'.",
  },
  zeroPrice: { hi: "दाम ₹0 नहीं हो सकता। कृपया असली दाम बताइए।", en: "The price cannot be ₹0. Please tell me the real price." },
  namePrice: {
    hi: "कृपया सामान का नाम और दाम एक साथ बताइए, जैसे: इस्त्री 2,000। या 'नहीं' कहिए।",
    en: "Please tell me the item's name and price together, for example: steam iron 2,000. Or say 'no'.",
  },
  whichWrong: {
    hi: "कोई बात नहीं। कौन सा दाम ग़लत है? सामान का नाम और सही दाम बताइए।",
    en: "No problem. Which one is wrong? Tell me the item and its right price.",
  },
  oneByOne: { hi: "कोई बात नहीं, एक-एक करके पूछती हूँ। ", en: "No problem, I will ask one at a time. " },
  skipped: { hi: "ठीक है, इसे अभी छोड़ देते हैं। ", en: "Okay, we will skip that for now. " },
  chooseAgain: {
    hi: "कृपया एक चुनिए: यह सवाल छोड़ें, या इसे फ़ॉर्म में भरें। आप चाहें तो जवाब अब भी लिख सकती हैं।",
    en: "Please choose one: skip this question, or fill it in the form. You can still type the answer if you like.",
  },
} as const;
const OTHER_EQUIPMENT: Bi = { hi: "और सामान", en: "other equipment" };

/** Extract the answer for one field: by rules when it is simple, else LLM structured output cross-checked by the rules. */
export async function extractField(llm: LLMProvider, def: FieldDef, id: string, answer: string, question: string): Promise<Extraction> {
  const quick = quickExtract(def, answer);
  if (quick) return quick;
  let ex: Extraction;
  try {
    ex = await llm.structured({
      task: "interview.extract",
      system:
        "Extract the founder's answer to the question into JSON {value, confidence, name?}. The answer may be in Hindi (Devanagari " +
        "or English letters) or English. value is a number for amounts/counts (rupees, digits only), true/false for yes/no, one " +
        "of the allowed option keys for choices, or the text itself (as she wrote it). confidence 0-1. Use null if the answer " +
        "does not contain it. Never guess numbers the founder did not say. For other equipment, name is the item's name as she said it.",
      prompt: `Field: ${id} (${def.kind})\nAllowed options: ${def.options ? Object.keys(def.options).join(", ") : "-"}\nQuestion: ${question}\nAnswer: ${answer}`,
      context: { field: id, kind: def.kind, answer },
      schema: ExtractionSchema,
    });
  } catch {
    ex = ruleExtract(def, answer);
    // several numbers and no AI to say which one is meant: ask again instead of guessing
    if (typeof ex.value === "number" && id !== "age" && extractNumbers(answer).length > 2) ex = { ...ex, confidence: 0.3 };
  }
  // "no rent, I work from home" is not a "no" to this question
  if (def.kind === "yesno" && ex.value === false && !clearNo(def.id, answer)) return { value: null, confidence: 0 };
  // Real models often return amounts as text ("50000", "₹44,000", "1.8 lakh"): make them numbers first,
  // so the safety check below always applies (a number as text must not slip past it).
  if (["number", "money", "capex", "capex_extra"].includes(def.kind) && typeof ex.value === "string") ex = { ...ex, value: numberFromText(ex.value) };
  // Safety: a numeric value must be one the founder actually said (digits or Hindi number words).
  if (["number", "money", "capex", "capex_extra"].includes(def.kind) && typeof ex.value === "number" && ex.value !== 0) {
    const said = extractNumbers(answer).map((s) => s.value);
    if (!said.includes(ex.value)) ex = { ...ex, confidence: Math.min(ex.confidence, 0.3) };
  }
  if (def.options && typeof ex.value === "string" && !(ex.value in def.options)) ex = { ...ex, value: null, confidence: 0 };
  return ex;
}

/** "₹44,000" -> 44000; "1.8 lakh" / "teen hazaar" -> via the Hindi number parser; otherwise null. */
function numberFromText(v: string): number | null {
  const plain = v.replace(/[₹,\s]|rs\.?|rupees?|रुपये|रुपए/gi, "");
  if (/^\d+(\.\d+)?$/.test(plain)) return Number(plain);
  const found = extractNumbers(v).map((n) => n.value);
  return found.length ? Math.max(...found) : null;
}

function say(state: InterviewState, reply: Reply): Reply {
  state.transcript.push({ role: "taiyaar", text: reply.text, field: reply.field ?? undefined });
  return reply;
}

function readbackReply(state: InterviewState, bench: BenchmarkLookup, field: string, value: number, name?: string, prefix: Bi = EMPTY): Reply {
  const ctx = { unit: unitOf(state, bench), units: unitsOf(state, bench), item: field.startsWith("capex.") ? itemOf(field, state, bench) : undefined, extraName: name };
  const text = bothLangs((lang) => readback(field, value, { ...ctx, extraName: name || OTHER_EQUIPMENT[lang] }, lang));
  return say(state, { text: join(prefix, text), field, kind: "readback", expects: "yesno" });
}

function askNext(state: InterviewState, bench: BenchmarkLookup, prefix: Bi = EMPTY): Reply {
  const id = nextField(state, bench);
  state.current = id;
  state.offer = null;
  if (!id) {
    const missing = missingRequired(state);
    if (missing.length) {
      // she skipped something the plan needs: the form shows exactly those inputs
      const labels = bothLangs((lang) => missing.map((m) => labelOf(m, state, bench)[lang]).join(", "));
      const text = bothLangs((lang) =>
        lang === "hi"
          ? `शुक्रिया! अभी कुछ जानकारी बाक़ी है: ${labels.hi}। पूरा करने के लिए इसे फ़ॉर्म में भरिए।`
          : `Thank you! A few details are still missing: ${labels.en}. Please fill them in the form to finish.`,
      );
      return say(state, { text: join(prefix, text), field: null, kind: "form", expects: "none", formField: formFieldOf(missing[0]) });
    }
    state.done = true;
    return say(state, { text: join(prefix, MSG.done), field: null, kind: "done", expects: "none" });
  }
  return say(state, { text: join(prefix, templateQuestion(id, state, bench)), field: id, kind: "question", expects: "answer" });
}

/** How many questions are left after this one (for "why are you asking?"). */
function leftAfter(state: InterviewState, bench: BenchmarkLookup, id: string): number {
  const skipped = new Set(state.skipped ?? []);
  return fieldOrder(state, bench).filter((f) => f !== id && (f === "capex_extra" ? !state.extraDone : !has(state, f) && !skipped.has(f))).length;
}

/** A short answer to an off-script question: why this is asked and what is still needed. */
function offScript(state: InterviewState, bench: BenchmarkLookup, id: string): Bi {
  const label = labelOf(id, state, bench);
  const n = leftAfter(state, bench, id);
  return bothLangs((lang) =>
    lang === "hi"
      ? `अच्छा सवाल है। लोन का हिसाब लगाने के लिए मुझे अभी यह जानकारी चाहिए: ${label.hi}। इसके बाद लगभग ${n} सवाल बचे हैं। `
      : `Good question. I ask because I still need this detail to work out your loan: ${label.en}. After this, about ${n} questions are left. `,
  );
}

/**
 * She did not give a usable answer. First miss: say why and ask once more (the question is then
 * shown twice at most). Second miss: offer "skip this question" or "fill it in the form".
 */
function miss(state: InterviewState, bench: BenchmarkLookup, id: string, answer: string, why: Bi, again: Bi): Reply {
  state.attempts[id] = (state.attempts[id] ?? 0) + 1;
  const formField = formFieldOf(id);
  if (state.attempts[id] >= 3) return say(state, { text: MSG.chooseAgain, field: id, kind: "choice", expects: "choice", formField });
  if (state.attempts[id] === 2) {
    state.offer = id;
    const label = labelOf(id, state, bench);
    const text = bothLangs((lang) =>
      lang === "hi"
        ? `मुझे अभी भी यह जानकारी नहीं मिली: ${label.hi}। आप यह सवाल अभी छोड़ सकती हैं, या यह हिस्सा फ़ॉर्म में भर सकती हैं।`
        : `I still could not get this detail: ${label.en}. You can skip this question for now, or fill this section in the form.`,
    );
    return say(state, { text, field: id, kind: "choice", expects: "choice", formField });
  }
  const reason = looksLikeQuestion(answer) ? offScript(state, bench, id) : why;
  return say(state, { text: join(reason, again), field: id, kind: state.pending ? "readback" : "clarify", expects: state.pending ? "yesno" : "answer" });
}

/** "Skip this question": move on; a required answer is then asked for in the form at the end. */
export function handleSkip(state: InterviewState, bench: BenchmarkLookup): Reply {
  const id = state.offer ?? state.pending?.field ?? state.current;
  state.pending = null;
  state.offer = null;
  if (id) {
    state.attempts[id] = 0;
    if (id === "capex_extra") state.extraDone = true;
    else state.skipped = [...new Set([...(state.skipped ?? []), id])];
  }
  return askNext(state, bench, MSG.skipped);
}

export async function startInterview(_llm: LLMProvider, state: InterviewState, bench: BenchmarkLookup): Promise<Reply> {
  if (state.done) return say(state, { text: MSG.alreadyDone, field: null, kind: "done", expects: "none" });
  if (state.pending?.items) return readbackAll(state, state.pending.items, bench);
  if (state.pending) return readbackReply(state, bench, state.pending.field, state.pending.value, state.pending.name);
  return askNext(state, bench, Object.keys(state.values).length ? MSG.welcomeBack : EMPTY);
}

function commit(state: InterviewState, field: string, value: number, name?: string) {
  state.attempts[field] = 0;
  if (field === "capex_extra") {
    if (value > 0) state.extraItems.push({ name: name || OTHER_EQUIPMENT.en, amount: value });
  } else state.values[field] = { value, confidence: 1, confirmed: true };
}

/** Profile facts that one sentence can carry; each is saved and its question skipped. */
const FACT_FIELDS = ["name", "age", "business_type", "location", "area", "is_woman", "social_category", "education", "existing_loans"] as const;
const CATEGORY_WORDS: Record<string, Bi> = {
  general: { hi: "सामान्य", en: "general" },
  sc: { hi: "SC", en: "SC" },
  st: { hi: "ST", en: "ST" },
  obc: { hi: "OBC", en: "OBC" },
  minority: { hi: "अल्पसंख्यक", en: "minority" },
};
const BUSINESS_WORDS: Record<string, Bi> = {
  tailoring: { hi: "सिलाई", en: "tailoring" },
  snacks: { hi: "नमकीन और पापड़ बनाना", en: "snack making" },
  beauty_parlour: { hi: "ब्यूटी पार्लर", en: "beauty parlour" },
};

/** Save every fact found in her message that is not answered yet; returns the fields saved. */
function applyFacts(state: InterviewState, answer: string, read: Facts): string[] {
  // the rules win; the AI fills in what they did not find
  const facts = { ...read, ...extractFacts(answer) } as Record<string, string | number | boolean>;
  const saved: string[] = [];
  for (const f of FACT_FIELDS) {
    const v = facts[f];
    if (v === undefined || has(state, f) || state.pending?.field === f) continue;
    state.values[f] = { value: v, confidence: 1, confirmed: true };
    if (f === "business_type" && !state.values.activity) state.values.activity = { value: describeWork(answer, v as BusinessType), confidence: 1, confirmed: true };
    state.skipped = (state.skipped ?? []).filter((x) => x !== f);
    saved.push(f);
  }
  return saved;
}

/** One line confirming what was understood: "Noted: name Sunita, age 28, business snack making, place Nashik (town or city). " */
function notedLine(state: InterviewState, saved: string[]): Bi {
  if (!saved.length) return EMPTY;
  const v = (f: string) => state.values[f]?.value;
  return bothLangs((lang) => {
    const hi = lang === "hi";
    const parts = saved.map((f) => {
      if (f === "name") return hi ? `नाम ${v(f)}` : `name ${v(f)}`;
      if (f === "age") return hi ? `उम्र ${v(f)} साल` : `age ${v(f)}`;
      if (f === "business_type") return hi ? `काम ${BUSINESS_WORDS[String(v(f))][lang]}` : `business ${BUSINESS_WORDS[String(v(f))][lang]}`;
      if (f === "social_category") return hi ? `श्रेणी ${CATEGORY_WORDS[String(v(f))].hi}` : `category ${CATEGORY_WORDS[String(v(f))].en}`;
      // her own words only in the screen's script (no mixed Hindi/English lines)
      if (f === "education") return hi ? `पढ़ाई${/[A-Za-z]/.test(String(v(f))) ? "" : ` ${v(f)}`}` : `education${/[\u0900-\u097F]/.test(String(v(f))) ? "" : ` ${v(f)}`}`;
      if (f === "is_woman") return hi ? "महिला उद्यमी" : "woman entrepreneur";
      if (f === "existing_loans") return v(f) ? (hi ? "एक और लोन चल रहा है" : "another loan is running") : hi ? "कोई और लोन नहीं" : "no other loan";
      if (f === "location") return hi ? `जगह ${v(f)}` : `place ${v(f)}`;
      return v(f) === "urban" ? (hi ? "शहर में" : "in a town or city") : hi ? "गाँव में" : "in a village";
    });
    return hi ? `नोट कर लिया: ${parts.join(", ")}। ` : `Noted: ${parts.join(", ")}. `;
  });
}

export async function handleAnswer(llm: LLMProvider, state: InterviewState, answer: string, bench: BenchmarkLookup): Promise<Reply> {
  if (state.done) return handleOne(llm, state, answer, bench);
  // One message can carry several facts ("My name is Sunita, I am 28 ... namkeen ... in Nashik city"): save
  // them all, skip their questions, and say in one line what was understood.
  const read = worthReading(state, answer) ? await readSentence(llm, answer) : { facts: {}, amounts: [] };
  const saved = applyFacts(state, answer, read.facts);
  const spoken = state.values.business_type ? read.amounts.filter((p) => !has(state, p.field)) : [];
  if (spoken.length) {
    // prices and daily sales she mentioned on the way: read back together with any other amount
    const others = amountsIn(state, answer, bench).filter((p) => !spoken.some((s) => s.field === p.field || s.value === p.value));
    state.transcript.push({ role: "founder", text: answer, field: state.current ?? undefined });
    const reply = readbackAll(state, [...others, ...spoken], bench);
    return withLine(state, notedLine(state, saved), reply);
  }
  if (!saved.length) return handleOne(llm, state, answer, bench);
  const id = state.current ?? nextField(state, bench);
  const line = notedLine(state, saved);
  const answersMore = state.pending !== null || amountsIn(state, answer, bench).length > 0;
  // (for the name question the rest of the sentence is not a name: ask again only if it was not found)
  if (!answersMore && (!id || saved.includes(id) || id === "name")) {
    state.transcript.push({ role: "founder", text: answer, field: id ?? undefined });
    state.attempts[id ?? ""] = 0;
    return askNext(state, bench, line);
  }
  // the facts came with the answer to another question (e.g. a price): answer that too
  return withLine(state, line, await handleOne(llm, state, answer, bench));
}

/** The same reply with "Noted: ..." in front, also in the saved chat. */
function withLine(state: InterviewState, line: Bi, reply: Reply): Reply {
  const out = { ...reply, text: join(line, reply.text) };
  const last = state.transcript[state.transcript.length - 1];
  if (last?.role === "taiyaar") last.text = out.text;
  return out;
}

/** A long answer the rules may not fully understand: how she introduces herself, or prices and daily sales on the way. */
function worthReading(state: InterviewState, answer: string): boolean {
  if (state.pending || answer.trim().split(/\s+/).length < 6) return false;
  const introduction = state.current === "name" && Object.keys(extractFacts(answer)).length < 4;
  const prices = extractNumbers(answer).length >= 2 && SPOKEN_AMOUNTS.some((f) => !has(state, f));
  return introduction || prices;
}

/** Several amounts, or an amount for another item than the one asked: each with its own field. Empty: one plain answer. */
function amountsIn(state: InterviewState, answer: string, bench: BenchmarkLookup): Pair[] {
  const bt = state.values.business_type?.value as BusinessType | undefined;
  if (!bt) return [];
  const current = state.pending?.field ?? state.current;
  const asked = current ? fieldDef(current).kind : null;
  const equipment = asked === "capex" || asked === "capex_extra";
  let pairs = amountPairs(answer, bench(bt).standard_capex_items, current);
  if (asked === "capex_extra" && !state.pending?.items) {
    // a price that is already settled is not changed here: a thing named now is one more item
    pairs = pairs.map((p) => (p.field.startsWith("capex.") && has(state, p.field) ? { field: "capex_extra", value: p.value, name: aliasSaid(answer, p.field, bench(bt)) } : p));
  }
  if (!equipment) pairs = pairs.filter((p) => !has(state, p.field) || p.field === current);
  const other = pairs.some((p) => p.field !== current && p.field !== "capex_extra");
  return pairs.length >= 2 || other ? pairs : [];
}

/** The word she used for a standard item, as an item name ("Weighing Scale"). */
function aliasSaid(answer: string, field: string, b: BenchmarkFile): string {
  const item = b.standard_capex_items.find((i) => `capex.${i.id}` === field);
  const said = (item?.aliases ?? []).filter((a) => answer.toLowerCase().normalize("NFC").includes(a.normalize("NFC"))).sort((x, y) => y.length - x.length)[0];
  return said ? said.replace(/\b[a-z]/g, (c) => c.toUpperCase()) : (item?.en ?? "");
}

/** "fryer / wok and burner ₹25,000, packing (sealing) machine ₹1,50,000" */
function listAmounts(state: InterviewState, items: Pair[], bench: BenchmarkLookup): Bi {
  return bothLangs((lang) =>
    items
      .map((p, i) => {
        const label = p.field === "capex_extra" ? itemName(p.name ?? "", i + 1, lang) : labelOf(p.field, state, bench)[lang];
        if (p.value === 0 && p.field.startsWith("capex.")) return lang === "hi" ? `${label} नहीं चाहिए` : `${label} not needed`;
        if (p.field === "expected_units_per_day" || p.field === "daily_capacity") return `${label} ${groupIndian(p.value)}`;
        return `${label} ${formatInr(toPaise(p.value))}`;
      })
      .join(", "),
  );
}

function readbackAll(state: InterviewState, items: Pair[], bench: BenchmarkLookup): Reply {
  state.pending = items.length === 1 ? { ...items[0] } : { ...items[0], items };
  if (items.length === 1) return readbackReply(state, bench, items[0].field, items[0].value, items[0].name);
  const list = listAmounts(state, items, bench);
  return say(state, { text: { hi: `आपने कहा: ${list.hi}। सही है?`, en: `You said: ${list.en}. Is that right?` }, field: items[0].field, kind: "readback", expects: "yesno" });
}

/** A new amount replaces the one for the same item; the others stay. */
function mergePairs(old: Pair[], now: Pair[]): Pair[] {
  const same = (a: Pair, b: Pair) => a.field === b.field && (a.field !== "capex_extra" || (a.name ?? "").toLowerCase() === (b.name ?? "").toLowerCase());
  return [...old.map((o) => now.find((n) => same(o, n)) ?? o), ...now.filter((n) => !old.some((o) => same(o, n)))];
}

/** Waiting for her yes to several amounts read back together. */
function handleSeveral(state: InterviewState, items: Pair[], answer: string, bench: BenchmarkLookup): Reply {
  const p = state.pending!;
  const yn = parseYesNo(answer);
  const said = extractNumbers(answer).length > 0;
  if (yn === "yes" && !said) {
    for (const i of items) commit(state, i.field, i.value, i.name);
    state.pending = null;
    return askNext(state, bench, MSG.ok);
  }
  const bt = state.values.business_type?.value as BusinessType;
  // an amount without a name is not guessed to be the first item's; a new name is one more item
  const equipment = items.some((i) => i.field.startsWith("capex"));
  const now = amountPairs(answer, bench(bt).standard_capex_items, equipment ? "capex_extra" : null);
  if (now.length) {
    state.attempts[p.field] = 0;
    return readbackAll(state, mergePairs(items, now), bench);
  }
  state.attempts[p.field] = (state.attempts[p.field] ?? 0) + 1;
  if (state.attempts[p.field] >= 3) {
    // still not clear: ask for these one at a time
    state.attempts[p.field] = 0;
    state.pending = null;
    return askNext(state, bench, MSG.oneByOne);
  }
  const list = listAmounts(state, items, bench);
  const text =
    yn === "no" || said
      ? MSG.whichWrong
      : { hi: `${MSG.yesNoOnly.hi}${list.hi}। सही है?`, en: `${MSG.yesNoOnly.en}${list.en}. Is that right?` };
  return say(state, { text, field: p.field, kind: "readback", expects: yn === "no" || said ? "answer" : "yesno" });
}

async function handleOne(llm: LLMProvider, state: InterviewState, answer: string, bench: BenchmarkLookup): Promise<Reply> {
  state.transcript.push({ role: "founder", text: answer, field: state.pending?.field ?? state.current ?? undefined });
  if (state.done) return say(state, { text: MSG.alreadyDone, field: null, kind: "done", expects: "none" });

  // 1. Waiting for yes/no on a read-back.
  if (state.pending) {
    const p = state.pending;
    if (p.items) return handleSeveral(state, p.items, answer, bench);
    const named = amountsIn(state, answer, bench);
    if (named.length) {
      // "no, the fryer is 25 hazaar and the packing machine dedh lakh": the amount she refused is dropped unless she gave it again
      const old: Pair[] = parseYesNo(answer) === "no" ? [] : [{ field: p.field, value: p.value, name: p.name }];
      return readbackAll(state, mergePairs(old, named), bench);
    }
    if (state.offer === p.field && saysSkip(answer)) return handleSkip(state, bench);
    const yn = parseYesNo(answer);
    const correction = extractNumbers(answer);
    if (yn === "yes" && correction.length === 0) {
      commit(state, p.field, p.value, p.name);
      state.pending = null;
      return askNext(state, bench, MSG.ok);
    }
    if (correction.length > 0 && p.field !== "capex_extra") {
      // "नहीं, बीस हज़ार" -> read back the corrected number
      const ex = await extractField(llm, fieldDef(p.field), p.field, answer, "correction");
      if (typeof ex.value === "number" && ex.confidence >= MIN_CONFIDENCE) {
        state.pending = { field: p.field, value: ex.value };
        return readbackReply(state, bench, p.field, ex.value);
      }
    }
    if (yn === "no") {
      state.pending = null;
      state.current = p.field;
      state.attempts[p.field] = (state.attempts[p.field] ?? 0) + 1;
      if (state.attempts[p.field] >= 2) {
        state.attempts[p.field] = 1;
        return miss(state, bench, p.field, answer, EMPTY, EMPTY);
      }
      return say(state, { text: join(MSG.again, templateQuestion(p.field, state, bench)), field: p.field, kind: "question", expects: "answer" });
    }
    const ctx = { unit: unitOf(state, bench), units: unitsOf(state, bench), item: p.field.startsWith("capex.") ? itemOf(p.field, state, bench) : undefined };
    const rb = bothLangs((lang) => readback(p.field, p.value, { ...ctx, extraName: p.name || OTHER_EQUIPMENT[lang] }, lang));
    return miss(state, bench, p.field, answer, MSG.yesNoOnly, rb);
  }

  // 2. Answer to the current question.
  const id = state.current ?? nextField(state, bench);
  if (!id) return askNext(state, bench);
  state.current = id;
  const def = fieldDef(id);
  if (state.offer === id && saysSkip(answer)) return handleSkip(state, bench);
  const question = templateQuestion(id, state, bench);
  const notUnderstood: Bi = { hi: `${MSG.notUnderstood.hi} `, en: `${MSG.notUnderstood.en} ` };

  // amounts for several things, or for another thing than the one asked: each goes to its own question
  const pairs = amountsIn(state, answer, bench);
  if (pairs.length) return readbackAll(state, pairs, bench);

  // "No / that's all" ends the equipment list; "not needed" skips a machine. Decided before the LLM,
  // which may read "no" as false or 0 (the cause of the old ₹0 read-back loop).
  if (def.kind === "capex_extra" && saysListDone(answer)) {
    state.extraDone = true;
    state.attempts[id] = 0;
    return askNext(state, bench, MSG.listDone);
  }
  if (def.kind === "capex" && saysNone(answer)) {
    state.values[id] = { value: 0, confidence: 1, confirmed: true }; // not needed: no item is added
    return askNext(state, bench, MSG.notNeeded);
  }

  const ex = await extractField(llm, def, id, answer, question.en);

  if (def.kind === "capex_extra") {
    if (ex.value === false) {
      state.extraDone = true;
      state.attempts[id] = 0;
      return askNext(state, bench, MSG.listDone);
    }
    if (typeof ex.value === "number" && ex.confidence >= MIN_CONFIDENCE && ex.value < MIN_ITEM_PRICE) {
      return miss(state, bench, id, answer, ex.value === 0 ? MSG.zeroItem : MSG.namePrice, EMPTY);
    }
    if (ex.value === true) return miss(state, bench, id, answer, MSG.namePrice, EMPTY);
  }

  if (ex.value === null || typeof ex.value === "boolean" !== (def.kind === "yesno") || ex.confidence < MIN_CONFIDENCE) {
    return miss(state, bench, id, answer, notUnderstood, question);
  }

  if (def.kind === "capex_extra") {
    state.pending = { field: id, value: ex.value as number, name: ex.name || undefined };
    return readbackReply(state, bench, id, ex.value as number, ex.name || undefined);
  }

  if (["number", "money", "capex"].includes(def.kind)) {
    const value = Number(ex.value);
    if (!Number.isFinite(value)) return miss(state, bench, id, answer, notUnderstood, question);
    if (def.kind === "capex" && value < MIN_ITEM_PRICE) return miss(state, bench, id, answer, MSG.zeroItem, EMPTY);
    if (id === "price_per_unit" && value <= 0) return miss(state, bench, id, answer, MSG.zeroPrice, EMPTY);
    if (def.kind === "money" && value === 0 && id.startsWith("monthly_")) {
      // "none" for rent, wages, ...: no cost, nothing to read back
      commit(state, id, 0);
      return askNext(state, bench, MSG.noCost);
    }
    state.pending = { field: id, value };
    return readbackReply(state, bench, id, value);
  }

  state.values[id] = { value: ex.value as string | boolean, confidence: ex.confidence, confirmed: true };
  if (id === "business_type") state.values.activity = { value: describeWork(answer, ex.value as BusinessType), confidence: 1, confirmed: true };
  return askNext(state, bench, MSG.gotIt);
}

/** The transcript in one language (her own answers are shown as she wrote them). */
export function transcriptIn(state: InterviewState | null, lang: Lang) {
  return (state?.transcript ?? []).map((t) => ({ role: t.role, text: typeof t.text === "string" ? t.text : t.text[lang], field: t.field }));
}

/** Build the engine input from a completed profile. */
export function toProjectInput(state: InterviewState, bench: BenchmarkLookup): ProjectInputRaw {
  const v = (id: string) => state.values[id]?.value;
  const bt = v("business_type") as BusinessType;
  const b = bench(bt);
  const capexItems = [
    ...b.standard_capex_items
      .map((i) => ({ name: i.en, labelHi: i.hi, amount: Number(v(`capex.${i.id}`) ?? 0), kind: i.kind as "machine" }))
      .filter((i) => i.amount > 0),
    ...realItems(state).map((i) => ({ name: i.name, labelHi: i.name === OTHER_EQUIPMENT.en ? OTHER_EQUIPMENT.hi : i.name, amount: i.amount, kind: "machine" as const })),
  ];
  const cat = String(v("social_category") ?? "general");
  return {
    // a placeholder: Taiyaar recommends the scheme (services/projectFile.ts) unless she chose one in the form
    scheme: (v("scheme_choice") === "mudra" ? "mudra" : "pmegp") as "pmegp" | "mudra",
    businessType: bt,
    sector: b.sector,
    activity: String(v("activity") ?? bt),
    area: v("area") as "urban" | "rural",
    age: Number(v("age")),
    gender: v("is_woman") === true ? "female" : "male",
    socialCategory: (["general", "sc", "st", "obc", "minority"].includes(cat) ? cat : "general") as "general",
    passedClass8: passedClass8(String(v("education") ?? "")),
    capexItems: capexItems.length ? capexItems : [{ name: "Equipment", labelHi: "सामान", amount: 0, kind: "machine" }],
    pricePerUnit: Number(v("price_per_unit")),
    rawMaterialPerUnit: Number(v("raw_material_per_unit")),
    expectedUnitsPerDay: Number(v("expected_units_per_day")),
    dailyCapacity: Number(v("daily_capacity")),
    monthlyRent: Number(v("monthly_rent") ?? 0),
    monthlyWages: Number(v("monthly_wages") ?? 0),
    monthlyUtilities: Number(v("monthly_utilities") ?? 0),
    monthlyOtherFixed: Number(v("monthly_other_fixed") ?? 0),
    monthlyHouseholdDrawings: Number(v("monthly_household_drawings") ?? 0),
  };
}

/** Profile fields for documents (no ID numbers are ever collected). */
export function profileOf(state: InterviewState) {
  const v = (id: string) => state.values[id]?.value;
  return {
    name: String(v("name") ?? ""),
    education: String(v("education") ?? ""),
    location: String(v("location") ?? ""),
    existingLoans: v("existing_loans") === true,
  };
}
