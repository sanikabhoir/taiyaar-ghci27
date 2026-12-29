/**
 * Deterministic rule-based extraction from a free-speech answer. Used by the mock LLM and as a
 * cross-check on real-LLM extractions (a number the founder did not say is never accepted).
 */
import { extractNumbers, parseYesNo } from "../lib/hindiNumbers.js";
import { ENUM_OPTIONS, type FieldDef } from "./fields.js";

const BUSINESS_WORDS = ENUM_OPTIONS.business_type;

export interface Extraction {
  value: string | number | boolean | null;
  confidence: number;
  /** Only for capex_extra: the item name. */
  name?: string;
}

const NONE_LATIN = /\b(nahi chahiye|nahi|nahin|koi nahi|none|zero|shunya|apni jagah|apna ghar|nil|kuch nahi|not needed|no)\b/;
const NONE_DEV = /(^|[^\p{L}\p{M}])(नहीं|नही|कोई नहीं|शून्य|अपनी जगह|अपना घर|कुछ नहीं|ज़रूरत नहीं)(?=$|[^\p{L}\p{M}])/u;
const isNone = (t: string) => NONE_LATIN.test(t.toLowerCase()) || NONE_DEV.test(t.normalize("NFC"));

const nfc = (t: string) => t.normalize("NFC").toLowerCase().replace(/[’`]/g, "'").replace(/[.,!?।]/g, " ");
/** A regular expression for any of these whole words (Latin or Devanagari), for text from `nfc`. */
export const wholeWords = (list: string[]) => words(list);
const words = (list: string[]) => new RegExp(`(^|[^\\p{L}\\p{M}'])(${list.map((w) => w.normalize("NFC").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?=$|[^\\p{L}\\p{M}'])`, "u");
/** "That's the whole list": no / none / nothing / that's all / nahi / बस / कुछ नहीं ... */
const LIST_DONE = words([
  "no", "nope", "none", "nothing", "nothing else", "nothing more", "no more", "no thanks", "that's all", "thats all", "that is all", "that's it", "thats it",
  "done", "finished", "enough", "not needed", "nahi", "nahin", "nai", "nahi chahiye", "kuch nahi", "koi nahi", "aur nahi", "aur kuch nahi", "bas", "bas itna",
  "itna hi", "bus itna", "नहीं", "नही", "बस", "कुछ नहीं", "और नहीं", "और कुछ नहीं", "कोई नहीं", "इतना ही", "बस इतना", "नहीं चाहिए", "ज़रूरत नहीं",
]);
const SKIP = words(["skip", "skip it", "skip this", "next", "chhodo", "chodo", "chhodiye", "chhod do", "aage badho", "aage chalo", "छोड़ें", "छोड़िए", "छोड़ो", "छोड़ दो", "छोड़ दीजिए", "आगे बढ़ें", "आगे बढ़िए", "आगे चलें"]);
const QUESTION = words([
  "why", "what", "how", "when", "where", "who", "which", "kyon", "kyun", "kyu", "kya", "kaise", "kab", "kahan", "kitne sawal",
  "क्यों", "क्या", "कैसे", "कब", "कहाँ", "किसलिए", "कितने सवाल",
]);
/** Equipment prices below this are not a price (e.g. "ek aur machine" is "one more machine"). */
export const MIN_ITEM_PRICE = 100;
const hasPrice = (t: string) => extractNumbers(t).some((n) => n.value >= MIN_ITEM_PRICE);
const DONT_KNOW = words([...ENUM_OPTIONS.scheme.unknown, "no idea", "pata nahin", "nahin pata"]);
/** "I do not know": never an answer of "no" or zero. */
export const saysDontKnow = (t: string) => DONT_KNOW.test(nfc(t));

/** She is saying the list is finished (and is not giving a new item with a price). */
export const saysListDone = (t: string) => !hasPrice(t) && !saysDontKnow(t) && (LIST_DONE.test(nfc(t)) || isNone(t));
/** She does not need this item / has no such cost. */
export const saysNone = (t: string) => !hasPrice(t) && !saysDontKnow(t) && (isNone(t) || LIST_DONE.test(nfc(t)));
export const saysSkip = (t: string) => SKIP.test(nfc(t));
/** An off-script question to Taiyaar ("why are you asking again?"). */
export const looksLikeQuestion = (t: string) => /[?？]/.test(t) || QUESTION.test(nfc(t));

const FILLER = new Set(
  (
    "mera meri mere naam main mai hoon hun hu hai hain ji aur bhi ek ki ka ke chahiye chahie rupaye rupay rupees rs wali wala hoga hogi kul lagbhag mein me se is ye yeh bas itna hi " +
    "my name is i am a an the of for also need costs cost worth rupee and no nahi nahin will be price daam rate about around lena lenge lungi " +
    "मेरा मेरी मेरे नाम मैं हूँ हूं है हैं जी और भी एक की का के चाहिए रुपये रुपए रुपया वाली वाला होगा होगी कुल लगभग में से यह ये बस इतना ही नहीं दाम लूँगी"
  )
    .split(" ")
    .map((w) => w.normalize("NFC")),
);
export const isFiller = (w: string) => FILLER.has(w.normalize("NFC").toLowerCase());
const MULTIPLIER_WORDS = /^(sau|hazaar|hazar|lakh|dedh|dhai|saadhe|sava|paune|सौ|हज़ार|हजार|लाख|डेढ़|ढाई|साढ़े|सवा|पौने)$/;

export const capitalise = (s: string) => s.replace(/\b\p{L}/gu, (c) => c.toUpperCase());

function matchEnum(text: string, options: Record<string, readonly string[]>): string | null {
  const t = ` ${text.normalize("NFC").toLowerCase().replace(/[.,!?।]/g, " ")} `;
  // longest keyword wins (so "pata nahi" beats "nahi", "anusuchit jati" beats "st")
  let best: { key: string; len: number } | null = null;
  for (const [key, words] of Object.entries(options)) {
    for (const w of words) {
      const re = new RegExp(`(^|[^\\p{L}\\p{M}])${w.normalize("NFC").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^\\p{L}\\p{M}]|$)`, "iu");
      if (re.test(t) && (!best || w.length > best.len)) best = { key, len: w.length };
    }
  }
  return best?.key ?? null;
}

function cleanText(text: string, field: string): string {
  let t = text.normalize("NFC").trim().replace(/[.!?।]+$/, "");
  if (field === "education") return educationIn(t, true) ?? t;
  if (field === "name" || field === "location") {
    t = t
      .split(/\s+/)
      .filter((w) => !FILLER.has(w.toLowerCase().replace(/[,।]/g, "")))
      .join(" ");
    return field === "name" ? capitalise(t) : t;
  }
  return t;
}

export function ruleExtract(def: FieldDef, answer: string): Extraction {
  const text = answer.trim();
  if (!text) return { value: null, confidence: 0 };
  switch (def.kind) {
    case "text": {
      const v = cleanText(text, def.id);
      return { value: v || null, confidence: v ? 0.9 : 0 };
    }
    case "enum": {
      const v = matchEnum(text, def.options ?? {});
      return { value: v, confidence: v ? 0.9 : 0 };
    }
    case "yesno": {
      const yn = parseYesNo(text);
      return { value: yn === null ? null : yn === "yes", confidence: yn ? 0.9 : 0 };
    }
    case "number":
    case "money":
    case "capex": {
      const nums = extractNumbers(text).map((s) => s.value);
      if (nums.length === 0) {
        if (def.kind !== "number" && isNone(text) && !saysDontKnow(text)) return { value: 0, confidence: 0.85 };
        return { value: null, confidence: 0 };
      }
      if (def.id === "age") {
        const age = nums.find((n) => n >= (def.min ?? 0) && n <= (def.max ?? 200));
        return age === undefined ? { value: null, confidence: 0.2 } : { value: age, confidence: 0.9 };
      }
      // e.g. "das machine, kul ek lakh assi hazaar": the amount is the largest number said
      const v = Math.max(...nums);
      if ((def.min !== undefined && v < def.min) || (def.max !== undefined && v > def.max)) return { value: v, confidence: 0.3 };
      return { value: v, confidence: nums.length > 2 ? 0.7 : 0.9 };
    }
    case "capex_extra": {
      const nums = extractNumbers(text).map((s) => s.value);
      if (nums.length === 0 || (parseYesNo(text) === "no" && Math.max(...nums) < 100)) {
        return parseYesNo(text) === "no" || isNone(text)
          ? { value: 0, confidence: 0.9, name: "" }
          : { value: null, confidence: 0 };
      }
      const amount = Math.max(...nums);
      const words = text
        .normalize("NFC")
        .toLowerCase()
        .replace(/[₹,.।]/g, " ")
        .split(/\s+/)
        .filter((w) => w && !FILLER.has(w) && extractNumbers(w).length === 0 && !MULTIPLIER_WORDS.test(w));
      const name = capitalise(words.join(" ").trim());
      return { value: amount, confidence: name ? 0.85 : 0.4, name };
    }
  }
}

/** Facts that can come together in one sentence ("My name is Sunita, I am 28 ... namkeen ... in Nashik city"). */
export interface Facts {
  name?: string;
  age?: number;
  business_type?: "tailoring" | "snacks" | "beauty_parlour";
  location?: string;
  area?: "rural" | "urban";
  social_category?: "general" | "sc" | "st" | "obc" | "minority";
  /** Short: "10th", "B.A." */
  education?: string;
  is_woman?: boolean;
  existing_loans?: boolean;
}

const NAME_WORD = "[A-Za-z\\p{Script=Devanagari}]+"; // needs the u flag (both users have it)
const NOT_A_NAME = new Set(["hai", "hain", "hoon", "hu", "is", "and", "aur", "i", "main", "मैं", "है", "हूँ", "और", "ji", "जी", "umar", "umra", "age", "उम्र", "from", "se", "से"]);
const NOT_A_FIRST_NAME = new Set(["indian", "hindu", "muslim", "christian", "sikh", "jain", "buddhist", "dalit", "maharashtrian", "married", "widowed", "single", "ready", "fine"]);
const NAME_RE = new RegExp(`(?:my name is|my name's|i am called|i'm called|mera naam|mera nam|meraa naam|mera name|मेरा नाम)\\s+(${NAME_WORD}(?:\\s+${NAME_WORD})?)`, "iu");
// only clear statements of age ("28 years old", "I am 28", "28 saal ki hoon", "उम्र 28"), never "12 years experience"
const AGE_RE = /(?:^|[^\d])(\d{2})\s*(?:years?\s+old|yrs?\s+old|saal ki|sal ki|baras ki|साल की|वर्ष की|बरस की)(?=$|[^\p{L}])/iu;
const AGE_RE2 = /(?:\bage|\bumar|\bumra|उम्र|आयु|\bi am|\bi'm)\s*(?:is|hai|है|:)?\s*(\d{2})(?!\d)(?!\s*(?:rs|rupees|₹|hazaar|thousand|%|st\b|nd\b|rd\b|th\b|vi\b|vin\b|pass\b|class\b|वीं|पास))/iu;
const PLACE_WORDS: Record<"rural" | "urban", string[]> = {
  rural: ["village", "gaon", "gaanv", "gav", "गाँव", "गांव"],
  urban: ["city", "town", "shahar", "sheher", "kasba", "शहर", "कस्बा", "क़स्बा", "नगर"],
};
const PLACE_RE = new RegExp(
  `(?:\\bin|\\bat|\\bfrom)\\s+([A-Z][A-Za-z]+)(?:\\s+(city|town|village|district))?|(${NAME_WORD})\\s+(${[...PLACE_WORDS.rural, ...PLACE_WORDS.urban].join("|")})(?:\\s+(?:mein|me|में|se|से))?`,
  "u",
);
/** "सतारा के पास गाँव में", "Satara ke paas ek gaon": the town she names, not the word "near". */
const NEAR_RE = new RegExp(`(${NAME_WORD})\\s+(?:के पास|के नज़दीक|ke paas|ke pass|ke najdeek)(?=.{0,20}(?:${[...PLACE_WORDS.rural, ...PLACE_WORDS.urban].join("|")}))`, "iu");
const NOT_A_PLACE = new Set([
  "paas", "pass", "ke paas", "near", "पास", "नज़दीक", "नजदीक", "छोटे", "chhote", "mere", "my", "our", "the", "a", "an", "apne", "hamare", "ek", "us", "is", "kaam", "kam", "ka", "ki", "ke", "mein", "hindi", "english", "pmegp", "mudra",
  "मेरे", "हमारे", "अपने", "एक", "उस", "इस", "काम", "का", "की", "के", "में", "हिंदी",
]);

/** Every profile fact in one free answer, by rules (deterministic). Only what she clearly said. */
export function extractFacts(text: string): Facts {
  const t = text.normalize("NFC");
  const out: Facts = {};
  const n = t.match(NAME_RE);
  if (n) {
    // up to two words, stopping at a word that starts the next clause ("Meena hai", "Sunita and")
    const parts: string[] = [];
    for (const w of n[1].split(/\s+/)) {
      if (NOT_A_NAME.has(w.toLowerCase())) break;
      parts.push(w);
    }
    if (parts.length) out.name = parts.join(" ");
  }
  if (!out.name) {
    // "I am Farida, 41": a capitalised word followed by a comma or the end
    const i = t.match(/^\s*(?:(?:hi|hello|namaste)[,!]?\s+)?(?:I am|I'm)\s+([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)\s*(?:,\s*(\d{2})(?!\d))?(?=[,.]|\s+and\b|\s*$)/);
    if (i && !NOT_A_FIRST_NAME.has(i[1].toLowerCase())) {
      out.name = i[1];
      if (i[2] && Number(i[2]) >= 10 && Number(i[2]) <= 90) out.age = Number(i[2]);
    }
  }
  const a = t.match(AGE_RE) ?? t.match(AGE_RE2);
  if (a) {
    const age = Number(a[1]);
    if (age >= 10 && age <= 90) out.age = age;
  }
  for (const [bt, list] of Object.entries(BUSINESS_WORDS) as Array<[Facts["business_type"] & string, readonly string[]]>) {
    if (words([...list]).test(nfc(t))) {
      out.business_type = bt;
      break;
    }
  }
  const near = t.match(NEAR_RE);
  if (near && !NOT_A_PLACE.has(near[1].toLowerCase())) out.location = near[1];
  const p = t.match(PLACE_RE);
  if (p) {
    const place = p[1] ?? p[3];
    const kind = (p[2] ?? p[4] ?? "").toLowerCase();
    if (!out.location && place && !NOT_A_PLACE.has(place.toLowerCase()) && !Object.values(BUSINESS_WORDS).some((l) => (l as readonly string[]).includes(place.toLowerCase()))) out.location = place;
    if (PLACE_WORDS.urban.includes(kind)) out.area = "urban";
    else if (PLACE_WORDS.rural.includes(kind)) out.area = "rural";
  }
  if (!out.area) {
    if (words(PLACE_WORDS.urban).test(nfc(t))) out.area = "urban";
    else if (words(PLACE_WORDS.rural).test(nfc(t))) out.area = "rural";
  }
  Object.assign(out, personalFacts(t));
  // a name that is really the place ("in Nashik") or the business is not a name
  if (out.name && out.location && out.name === out.location) delete out.name;
  return out;
}

/** Category named clearly, not just a word that is also something else ("general store", the surname "Jain"). */
const CATEGORY: Array<[NonNullable<Facts["social_category"]>, RegExp]> = [
  ["st", /scheduled tribe|anusuchit janjati|अनुसूचित जनजाति|एसटी|\bst (category|caste|varg|se\b|hoon|hun)/iu],
  ["sc", /scheduled caste|anusuchit jati|अनुसूचित जाति|एससी|\bsc (category|caste|varg|se\b|hoon|hun)/iu],
  ["obc", /\bobc\b|ओबीसी|backward class|pichda varg|पिछड़ा वर्ग/iu],
  ["minority", /\bminority\b|alpsankhyak|अल्पसंख्यक/iu],
  ["general", /\bgeneral (category|caste|class|varg|se\b|hoon|hun)|category (is |hai )?general|samanya (varg|shreni|category)|(सामान्य|जनरल) (वर्ग|श्रेणी)/iu],
];
const CLASS_WORDS: Array<[number, RegExp]> = [
  [5, words(["fifth", "paanchvi", "panchvi", "पाँचवीं", "पांचवीं"])],
  [8, words(["eighth", "aathvi", "athvi", "आठवीं"])],
  [9, words(["ninth", "nauvi", "नौवीं"])],
  [10, words(["tenth", "dasvi", "dasvin", "matric", "दसवीं", "मैट्रिक"])],
  [12, words(["twelfth", "barahvi", "barhvi", "barvi", "intermediate", "बारहवीं", "इंटरमीडिएट"])],
];
const STUDY = /graduat|स्नातक|ग्रेजुएट|stud(y|ied)|educat|\bpass\b|class|standard|school|padh|parh|degree|complete|पढ़|पास|कक्षा|स्कूल/iu;
const DEGREE = /(?:^|[^\p{L}])(b\.?\s?a|b\.?\s?com|b\.?\s?sc|b\.?\s?ed|m\.?\s?a|m\.?\s?com|m\.?\s?sc|iti|diploma|graduate|graduation|स्नातक|ग्रेजुएट|डिप्लोमा|बी\.?\s?ए|एम\.?\s?ए|बी\.?\s?कॉम)\.?(?=$|[^\p{L}])/iu;
const NO_SCHOOL = /never (went to school|studied)|no (schooling|education)|not studied|padhi nahi|padhai nahi|anpadh|पढ़ी नहीं|पढ़ाई नहीं|अनपढ़/iu;

/** "I studied till 10th" -> "10th"; "दसवीं तक पढ़ी हूँ" -> "10वीं"; null when she did not talk about school. */
export function educationIn(text: string, asked = false): string | null {
  const t = text.normalize("NFC");
  const hi = /[\u0900-\u097F]/.test(t);
  if (NO_SCHOOL.test(t)) return hi ? "स्कूल नहीं गईं" : "No schooling";
  if (!asked && !STUDY.test(t)) return null;
  const degree = t.match(DEGREE);
  if (degree) {
    const d = degree[1].replace(/\s/g, "");
    if (/^(b|m)\.?a$/i.test(d)) return `${d[0].toUpperCase()}.A.`;
    return d.charAt(0).toUpperCase() + d.slice(1);
  }
  const cls = t.match(/(?:^|[^\d])(\d{1,2})\s*(?:st|nd|rd|th|vi|vin|वीं|वी)(?=$|[^\p{L}])/iu) ?? t.match(/(?:class|standard|std|कक्षा)\s*(\d{1,2})(?!\d)/iu) ?? t.match(/(?:^|[^\d])(\d{1,2})\s*(?:pass\b|पास)/iu);
  const n = cls ? Number(cls[1]) : CLASS_WORDS.find(([, re]) => re.test(nfc(t)))?.[0];
  if (!n || n > 12) return null;
  return hi ? `${n}वीं` : n === 1 ? "1st" : n === 2 ? "2nd" : n === 3 ? "3rd" : `${n}th`;
}

const WOMAN_WORD = new Set(["woman", "female", "lady", "mahila", "aurat", "stree", "महिला", "औरत", "स्त्री"]);
const WOMAN = /\b(i am|i'm)\s+(a|an)\s+(\w+\s+)?(woman|lady|female|housewife)\b|\bmain\s+(ek\s+)?(\w+\s+)?(mahila|aurat)\b(?!.*\bnahi)|मैं\s+(एक\s+)?(महिला|औरत)(?!.*नहीं)/iu;
const NO_LOAN = /\bno\s+(other\s+|old\s+|existing\s+|running\s+|current\s+)*loans?\b(?!\s*need)|\b(don't|do not) have (a|any)( other)? loan|\bkoi\s+(aur\s+|purana\s+)?(loan|karz)\s+(nahi|nahin)\b(?!\s*chah)|कोई\s+(और\s+|पुराना\s+)?(लोन|क़र्ज़|कर्ज़)\s+नहीं(?!\s*चाह)/iu;
const HAS_LOAN = /\bi have (a|one|another)( other)?( running| old| existing)? loan\b|\b(loan|karz)\s+chal raha|लोन\s+चल रहा/iu;

/** Category, education, woman entrepreneur and running loans, when she says them in any message. */
function personalFacts(t: string): Facts {
  const out: Facts = {};
  // a part of the message that is only the word itself: "general, I studied till 10th"
  const parts = t.split(/[,;.।!?\n]|\s(?:and|aur|और)\s/u).map((p) => nfc(p).trim());
  for (const [key, list] of Object.entries(ENUM_OPTIONS.social_category) as Array<[NonNullable<Facts["social_category"]>, readonly string[]]>)
    if (parts.length > 1 && parts.some((p) => list.some((w) => w.normalize("NFC") === p))) out.social_category ??= key;
  for (const [key, re] of CATEGORY) if (re.test(t)) out.social_category ??= key;
  const edu = educationIn(t);
  if (edu) out.education = edu;
  if (WOMAN.test(t) || (parts.length > 1 && parts.some((p) => WOMAN_WORD.has(p)))) out.is_woman = true;
  if (NO_LOAN.test(t)) out.existing_loans = false;
  else if (HAS_LOAN.test(t)) out.existing_loans = true;
  return out;
}

const ABOUT: Record<string, RegExp> = {
  is_woman: words(["woman", "lady", "husband", "man", "brother", "son", "father", "mahila", "aurat", "pati", "bhai", "beta", "purush", "महिला", "औरत", "पति", "भाई", "बेटा", "पुरुष", "पिता"]),
  existing_loans: words(["loan", "loans", "karz", "karza", "emi", "udhaar", "लोन", "क़र्ज़", "कर्ज़", "कर्ज", "उधार", "किस्त"]),
};
/** A "no" that answers this question: short, starting with "no", or about the thing asked. "Kiraya nahi hai" is not. */
export const clearNo = (id: string, answer: string) =>
  parseYesNo(answer) === "no" && (wordCount(answer) <= 2 || /^\s*(no|nope|nahi|nahin|ji nahi|नहीं|नही|जी नहीं)(?=$|[^\p{L}\p{M}])/iu.test(answer.normalize("NFC")) ||
    // the "no" and the thing asked are in the same part: "महिला, कोई लोन नहीं" is a no to the loan only
    answer.split(/[,;.।!?\n]/).some((part) => parseYesNo(part) === "no" && (ABOUT[id]?.test(nfc(part)) ?? false)));

const wordCount = (t: string) => t.trim().split(/\s+/).length;
/** A different period than the question's ("700 a week" for daily sales): needs a closer look. */
const OTHER_PERIOD = words(["week", "weekly", "hafta", "hafte", "year", "yearly", "saal", "हफ़्ते", "हफ़्ता", "साल"]);

/**
 * Answers that need no LLM: yes/no, one plain number (digits or Hindi words), a category or business name,
 * "not needed", a short name or place. Null: free-form text, where the LLM helps.
 */
export function quickExtract(def: FieldDef, answer: string): Extraction | null {
  const n = wordCount(answer);
  const rule = ruleExtract(def, answer);
  const nothing: Extraction = { value: null, confidence: 0 };
  if (saysDontKnow(answer)) return nothing;
  switch (def.kind) {
    case "yesno":
      if (rule.value === false && !clearNo(def.id, answer)) return null;
      return rule.value !== null && n <= 6 && !looksLikeQuestion(answer) ? rule : null;
    case "enum": {
      const keys = Object.entries(def.options ?? {}).filter(([, list]) => words([...list]).test(nfc(answer)));
      return keys.length === 1 && n <= 8 && parseYesNo(answer) !== "no" && !looksLikeQuestion(answer) ? rule : null;
    }
    case "number":
    case "money":
    case "capex":
    case "capex_extra": {
      const numbers = extractNumbers(answer).length;
      if (numbers === 0) return rule.value !== null && n <= 6 ? rule : looksLikeQuestion(answer) ? nothing : null;
      if (numbers > 1 || n > 8 || (def.id !== "age" && OTHER_PERIOD.test(nfc(answer)))) return null;
      return def.kind === "capex_extra" && !rule.name ? null : rule;
    }
    case "text": {
      if (looksLikeQuestion(answer)) return null;
      if (def.id === "education") return rule.value !== null && n <= 6 ? rule : null;
      return n <= 5 && typeof rule.value === "string" && wordCount(rule.value) <= 3 && !/\d/.test(rule.value) ? rule : null;
    }
  }
}
