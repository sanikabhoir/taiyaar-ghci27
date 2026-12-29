/**
 * Hindi / Hinglish / English number normaliser.
 *   "dedh lakh" -> 150000, "dhai hazaar" -> 2500, "saadhe teen sau" -> 350,
 *   "paune do lakh" -> 175000, "sava lakh" -> 125000, "₹1,80,000" -> 180000, "18k" -> 18000,
 *   "१८ हज़ार" -> 18000, "ek lakh bees hazaar paanch sau" -> 120500.
 *
 * `strict` mode (used by the LLM number validator) ignores bare ambiguous words such as
 * "do" (two / "give"), "saath" (sixty / "with") and "no", unless they sit next to a multiplier.
 */

const ROMAN_UNITS: Record<string, number> = {};
const add = (n: number, ...words: string[]) => words.forEach((w) => (ROMAN_UNITS[w] = n));

// 0-99 (common Roman spellings)
add(0, "shunya", "zero", "sifar");
add(1, "ek", "one");
add(2, "do", "two");
add(3, "teen", "tin", "three");
add(4, "char", "chaar", "four");
add(5, "paanch", "panch", "paach", "five");
add(6, "chhe", "chhah", "chah", "che", "chheh", "six");
add(7, "saat", "sat", "seven");
add(8, "aath", "aat", "eight");
add(9, "nau", "nine");
add(10, "das", "dus", "ten");
add(11, "gyarah", "gyaarah", "gyara", "eleven");
add(12, "barah", "baarah", "bara", "twelve");
add(13, "terah", "tera", "thirteen");
add(14, "chaudah", "chauda", "fourteen");
add(15, "pandrah", "pandrah", "pandra", "fifteen");
add(16, "solah", "sola", "sixteen");
add(17, "satrah", "satra", "seventeen");
add(18, "atharah", "athara", "attharah", "athrah", "eighteen");
add(19, "unnis", "unees", "unnees", "nineteen");
add(20, "bees", "bis", "twenty");
add(21, "ikkis", "ikkees");
add(22, "baais", "bais", "baees");
add(23, "teis", "teyis", "tees_");
add(24, "chaubis", "chaubees");
add(25, "pachchis", "pachees", "pachis", "pachchees");
add(26, "chhabbis", "chabbis", "chhabbees");
add(27, "sattais", "sattaees");
add(28, "atthais", "athais", "atthaees");
add(29, "untis", "unatees");
add(30, "tees", "tis", "thirty");
add(31, "iktis", "ikattees");
add(32, "battis", "battees");
add(33, "taintis", "taintees");
add(34, "chautis", "chauntees");
add(35, "paintis", "paintees");
add(36, "chhattis", "chhattees", "chattis");
add(37, "saintis", "saintees");
add(38, "adtis", "artees", "adtees");
add(39, "untalis", "unchaalees");
add(40, "chalis", "chaalis", "chaalees", "forty");
add(41, "iktalis", "ikataalees");
add(42, "bayalis", "bayaalees");
add(43, "taintalis", "taintaalees");
add(44, "chavalis", "chauvalis", "chavaalees");
add(45, "paintalis", "paintaalees", "pentalis");
add(46, "chhiyalis", "chhiyaalees");
add(47, "saintalis", "saintaalees");
add(48, "adtalis", "artaalees");
add(49, "unchas", "unanchaas");
add(50, "pachas", "pachaas", "pachaas", "fifty");
add(51, "ikyavan", "ikyaavan");
add(52, "bavan", "baavan");
add(53, "tirpan", "tirepan");
add(54, "chauvan", "chauvan");
add(55, "pachpan");
add(56, "chhappan");
add(57, "sattavan");
add(58, "atthavan");
add(59, "unsath");
add(60, "saath", "sath", "sixty");
add(61, "iksath");
add(62, "basath");
add(63, "tirsath");
add(64, "chausath");
add(65, "painsath");
add(66, "chhiyasath");
add(67, "sadsath");
add(68, "adsath");
add(69, "unhattar");
add(70, "sattar", "seventy");
add(71, "ikhattar");
add(72, "bahattar");
add(73, "tihattar");
add(74, "chauhattar");
add(75, "pachhattar", "pachattar");
add(76, "chhihattar");
add(77, "satattar");
add(78, "athattar");
add(79, "unasi");
add(80, "assi", "eighty");
add(81, "ikyasi");
add(82, "bayasi");
add(83, "tirasi");
add(84, "chaurasi");
add(85, "pachasi");
add(86, "chhiyasi");
add(87, "sattasi");
add(88, "athasi");
add(89, "nawasi");
add(90, "nabbe", "nabbay", "ninety");
add(91, "ikyanve");
add(92, "banve");
add(93, "tiranve");
add(94, "chauranve");
add(95, "pachanve");
add(96, "chhiyanve");
add(97, "sattanve");
add(98, "attanve");
add(99, "ninyanve", "ninnyanve");
// fractional numbers
add(1.5, "dedh", "derh", "dedhh");
add(2.5, "dhai", "dhaai", "adhai", "adhaai");
add(0.5, "aadha", "adha", "half");
delete ROMAN_UNITS["tees_"];

/** Devanagari number words 0-99 (standard spellings, plus common variants and fractions). */
const DEVANAGARI_UNITS: Record<string, number> = {
  शून्य: 0, एक: 1, दो: 2, तीन: 3, चार: 4, पाँच: 5, छह: 6, सात: 7, आठ: 8, नौ: 9, दस: 10, ग्यारह: 11, बारह: 12, तेरह: 13, चौदह: 14, पंद्रह: 15, सोलह: 16, सत्रह: 17, अठारह: 18, उन्नीस: 19, बीस: 20, इक्कीस: 21, बाईस: 22, तेईस: 23, चौबीस: 24, पच्चीस: 25, छब्बीस: 26, सत्ताईस: 27, अट्ठाईस: 28, उनतीस: 29, तीस: 30, इकतीस: 31, बत्तीस: 32, तैंतीस: 33, चौंतीस: 34, पैंतीस: 35, छत्तीस: 36, सैंतीस: 37, अड़तीस: 38, उनतालीस: 39, चालीस: 40, इकतालीस: 41, बयालीस: 42, तैंतालीस: 43, चवालीस: 44, पैंतालीस: 45, छियालीस: 46, सैंतालीस: 47, अड़तालीस: 48, उनचास: 49, पचास: 50, इक्यावन: 51, बावन: 52, तिरेपन: 53, चौवन: 54, पचपन: 55, छप्पन: 56, सत्तावन: 57, अट्ठावन: 58, उनसठ: 59, साठ: 60, इकसठ: 61, बासठ: 62, तिरेसठ: 63, चौंसठ: 64, पैंसठ: 65, छियासठ: 66, सड़सठ: 67, अड़सठ: 68, उनहत्तर: 69, सत्तर: 70, इकहत्तर: 71, बहत्तर: 72, तिहत्तर: 73, चौहत्तर: 74, पचहत्तर: 75, छिहत्तर: 76, सतहत्तर: 77, अठहत्तर: 78, उन्यासी: 79, अस्सी: 80, इक्यासी: 81, बयासी: 82, तिरासी: 83, चौरासी: 84, पचासी: 85, छियासी: 86, सत्तासी: 87, अट्ठासी: 88, नवासी: 89, नब्बे: 90, इक्यानवे: 91, बानवे: 92, तिरानवे: 93, चौरानवे: 94, पंचानवे: 95, छियानवे: 96, सत्तानवे: 97, अट्ठानवे: 98, निन्यानवे: 99,
  पांच: 5, छः: 6, छ: 6, छे: 6, पन्द्रह: 15, चवालिस: 44, डेढ़: 1.5, डेढ: 1.5, ढाई: 2.5, आधा: 0.5,
};

const MULTIPLIERS: Record<string, number> = {
  sau: 100, sao: 100, saw: 100, hundred: 100, सौ: 100,
  hazaar: 1000, hazar: 1000, hajar: 1000, hajaar: 1000, hazaar_: 1000, thousand: 1000, हज़ार: 1000, हजार: 1000,
  lakh: 100000, lac: 100000, lakhs: 100000, laakh: 100000, lacs: 100000, लाख: 100000,
  crore: 10000000, karod: 10000000, karor: 10000000, करोड़: 10000000, करोड: 10000000,
};

const MODIFIERS: Record<string, "saadhe" | "paune" | "sava"> = {
  saadhe: "saadhe", sadhe: "saadhe", sade: "saadhe", saade: "saadhe", साढ़े: "saadhe", साढे: "saadhe",
  paune: "paune", pone: "paune", पौने: "paune",
  sava: "sava", sawa: "sava", सवा: "sava",
};

/** Words that are also common non-number words; ignored in strict mode unless next to a multiplier. */
const AMBIGUOUS = new Set(["do", "no", "saath", "sath", "sat", "aat", "tin", "che", "chah", "bis", "tis", "saw", "ek", "one", "das", "bara", "tera", "sola", "half", "aadha", "adha", "दो", "छ"]);
const CONNECTORS = new Set(["aur", "and", "और"]);

const DEV_DIGITS = "०१२३४५६७८९";

/** Unicode-normalise keys so composed and decomposed nukta forms (हज़ार / हज़ार) both match. */
const nfc = <T>(m: Record<string, T>): Record<string, T> =>
  Object.fromEntries(Object.entries(m).map(([k, v]) => [k.normalize("NFC"), v]));
const DEV = nfc(DEVANAGARI_UNITS);
const MUL = nfc(MULTIPLIERS);
const MOD = nfc(MODIFIERS);

export interface NumberSpan {
  value: number;
  text: string;
}

type Tok =
  | { k: "num"; v: number; raw: string; digit: boolean }
  | { k: "mul"; v: number; raw: string }
  | { k: "mod"; v: "saadhe" | "paune" | "sava"; raw: string }
  | { k: "conn"; raw: string }
  | { k: "word"; raw: string };

function normalise(text: string): string {
  let t = text.normalize("NFC").toLowerCase();
  t = t.replace(/[०-९]/g, (d) => String(DEV_DIGITS.indexOf(d)));
  t = t.replace(/(\d),(?=\d)/g, "$1"); // 1,80,000 -> 180000
  t = t.replace(/₹|\brs\.?(?=\s*\d)|\binr\b/g, " ");
  t = t.replace(/\/-/g, " ");
  t = t.replace(/(\d)\s*k\b/g, "$1 hazaar"); // 18k -> 18 hazaar
  t = t.replace(/(\d)(?=[a-z\p{Script=Devanagari}])/gu, "$1 "); // 18hazaar -> 18 hazaar
  t = t.replace(/([a-z\p{Script=Devanagari}])(?=\d)/gu, "$1 ");
  t = t.replace(/(\d+(?:\.\d+)?)\s*%/g, "$1 percent");
  return t;
}

function tokenize(text: string): Tok[] {
  const raw = normalise(text).split(/[\s,;:!?()"'“”‘’\-–—/]+|\.(?!\d)/).filter(Boolean);
  return raw.map((w): Tok => {
    if (/^\d+(\.\d+)?$/.test(w)) return { k: "num", v: Number(w), raw: w, digit: true };
    if (w in MUL) return { k: "mul", v: MUL[w], raw: w };
    if (w in MOD) return { k: "mod", v: MOD[w], raw: w };
    if (w in ROMAN_UNITS) return { k: "num", v: ROMAN_UNITS[w], raw: w, digit: false };
    if (w in DEV) return { k: "num", v: DEV[w], raw: w, digit: false };
    if (CONNECTORS.has(w)) return { k: "conn", raw: w };
    return { k: "word", raw: w };
  });
}

const applyMod = (m: "saadhe" | "paune" | "sava", n: number) =>
  m === "saadhe" ? n + 0.5 : m === "paune" ? n - 0.25 : n + 0.25;
const modAlone = (m: "saadhe" | "paune" | "sava") => (m === "sava" ? 1.25 : m === "paune" ? 0.75 : 1.5);
const clean = (x: number) => Math.round(x * 100) / 100;

/** All numbers mentioned in the text, in order. */
export function extractNumbers(text: string, opts: { strict?: boolean } = {}): NumberSpan[] {
  const toks = tokenize(text);
  const out: NumberSpan[] = [];
  let total = 0;
  let cur = 0;
  let mod: "saadhe" | "paune" | "sava" | null = null;
  let parts: string[] = [];
  let active = false;
  let sawMultiplier = false;

  const flush = () => {
    if (active) out.push({ value: clean(total + cur), text: parts.join(" ") });
    total = 0;
    cur = 0;
    mod = null;
    parts = [];
    active = false;
    sawMultiplier = false;
  };

  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    const next = toks[i + 1];
    if (t.k === "num") {
      if (opts.strict && !t.digit && AMBIGUOUS.has(t.raw) && !(next && next.k === "mul") && !mod) {
        flush();
        continue;
      }
      if (active && cur > 0 && cur < 100 && !mod) flush(); // "4 5" / "10 se 12": separate numbers
      // "200 एक नग": a number of 100 or more without a multiplier is complete; the next number word is separate
      if (active && !sawMultiplier && cur >= 100) flush();
      const v = mod ? applyMod(mod, t.v) : t.v;
      mod = null;
      cur += v;
      parts.push(t.raw);
      active = true;
    } else if (t.k === "mul") {
      if (opts.strict && AMBIGUOUS.has(t.raw) && !active && !mod) continue;
      const base = cur || (mod ? modAlone(mod) : active ? 0 : 1);
      mod = null;
      if (t.v === 100) cur = (base || 1) * 100;
      else {
        total += (base || (total === 0 ? 1 : 0)) * t.v;
        cur = 0;
      }
      parts.push(t.raw);
      active = true;
      sawMultiplier = true;
    } else if (t.k === "mod") {
      if (active && (cur > 0 || total > 0) && !(next && next.k === "num")) {
        parts.push(t.raw);
        continue;
      }
      if (active && cur > 0 && cur < 100) flush();
      mod = t.v;
      parts.push(t.raw);
      active = true;
    } else if (t.k === "conn") {
      if (!(active && sawMultiplier && next && (next.k === "num" || next.k === "mod"))) flush();
      else parts.push(t.raw);
    } else {
      flush();
    }
  }
  flush();
  return out.filter((s) => !(s.value === 0 && /^(saadhe|sava|paune)$/.test(s.text)));
}

/** The text cut at its numbers, in order: "fryer 25 hazaar aur mixer 3000" -> words "fryer", 25000, words "aur mixer", 3000. */
export function numberPieces(text: string): Array<{ words: string } | { value: number }> {
  const toks = tokenize(text).map((t) => t.raw);
  const out: Array<{ words: string } | { value: number }> = [];
  let i = 0;
  for (const span of extractNumbers(text)) {
    const parts = span.text.split(" ");
    let at = i;
    while (at < toks.length && !parts.every((p, k) => toks[at + k] === p)) at++;
    if (at > i) out.push({ words: toks.slice(i, at).join(" ") });
    out.push({ value: span.value });
    i = at + parts.length;
  }
  if (i < toks.length) out.push({ words: toks.slice(i).join(" ") });
  return out;
}

/** The first number in the text, or null. */
export function parseNumber(text: string): number | null {
  const spans = extractNumbers(text);
  return spans.length ? spans[0].value : null;
}

// Devanagari has no \b word boundary in JS regex, so whole words are matched against letters + marks.
const dev = (words: string) => new RegExp(`(^|[^\\p{L}\\p{M}])(${words})(?=$|[^\\p{L}\\p{M}])`, "u");
const YES_LATIN = /\b(haan|haa|ha|han|ji haan|ji|sahi|theek|thik|bilkul|yes|yeah|correct|right|ok|okay)\b/;
const YES_DEV = dev("हाँ|हां|हा|सही|ठीक|जी|बिल्कुल|बिलकुल");
const NO_LATIN = /\b(nahi|nahin|nai|na|galat|no|nope|wrong|mat)\b/;
const NO_DEV = dev("नहीं|नही|नहि|गलत|ग़लत|ना|मत");

/** Yes/no detection for read-back answers. "nahi" wins over "theek" ("theek nahi hai"). */
export function parseYesNo(text: string): "yes" | "no" | null {
  const t = text.normalize("NFC").toLowerCase();
  if (NO_LATIN.test(t) || NO_DEV.test(t)) return "no";
  if (YES_LATIN.test(t) || YES_DEV.test(t)) return "yes";
  return null;
}
