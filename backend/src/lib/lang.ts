/**
 * One language at a time: Hindi (Devanagari only) or English (plain English only), never mixed.
 * Used to check every AI-written text before it reaches the founder, and by the i18n tests.
 *  - Hindi: no Latin-script words except standard acronyms (PMEGP, EMI, FSSAI, PDF, Rs ...).
 *    This also rejects romanised Hindi ("aapka", "kitna").
 *  - English: no Devanagari, and no romanised Hindi words.
 */
export type Lang = "hi" | "en";
export const LANGS = ["hi", "en"] as const;

/** Latin-script tokens allowed inside Hindi text: standard acronyms and the rupee abbreviation. */
export const ALLOWED_LATIN_IN_HINDI = new Set([
  "PMEGP", "EMI", "FSSAI", "PDF", "Rs", "DIC", "DSCR", "SHG", "EDP", "GST", "KVIC", "CSC", "SC", "ST", "OBC",
  "MSME", "ID", "UPI", "OTP", "PAN", "JPG", "PNG", "WebP", "PMMY",
]);

/** Common Hindi words written in English letters; none may appear in English-mode text. */
export const ROMANISED_HINDI = new Set(
  (
    "aap aapka aapki aapke aapko apna apni apne kitna kitni kitne kya kyun kaise kaun hai hain hoga hogi honge tha thi " +
    "nahi nahin haan haanji ji theek thik achha accha bahut kripya shukriya dhanyavaad namaste lekin aur mein mujhe " +
    "humne hum yeh woh kisht kharcha kharche paisa paise rupaye rupay yojana bikri munafa bachat karein kijiye bataiye " +
    "chahiye chahti chahte karna karni sakti sakte wala wali raha rahi gaya gayi abhi phir sirf saal mahina mahine roz " +
    "hafta hafte dukaan grahak kaam ghar silai namkeen sahi galat"
  ).split(/\s+/),
);

const DEVANAGARI = /\p{Script=Devanagari}/u;
const LATIN_WORD = /[A-Za-z][A-Za-z']*/g;

/**
 * Problems that make `text` unacceptable in `lang` (empty = OK). `names` are proper nouns she typed herself
 * (her name, her village): they may appear as written, in either script.
 */
export function languageProblems(text: string, lang: Lang, names: string[] = []): string[] {
  for (const n of names) if (n.trim().length > 1) text = text.split(n.trim()).join(" ");
  const problems: string[] = [];
  // e.g. a Chinese full stop "。" from the model, or Urdu/Bengali letters
  const foreign = text.match(/[^\p{Script=Devanagari}\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]|[\u3000-\u303F\uFF00-\uFFEF]/gu);
  if (foreign) problems.push(`characters from another script: ${[...new Set(foreign)].slice(0, 5).join(" ")}`);
  const codes = text.match(/\b[A-Z]{2,}(?:_[A-Z]+)+\b/g);
  if (codes) problems.push(`internal codes must not appear: ${[...new Set(codes)].join(", ")}`);
  if (lang === "hi") {
    const bad = [...new Set((text.match(LATIN_WORD) ?? []).filter((w) => !ALLOWED_LATIN_IN_HINDI.has(w)))];
    if (bad.length) problems.push(`Latin-script words in Hindi text: ${bad.slice(0, 8).join(", ")}`);
    if (!DEVANAGARI.test(text) && text.trim()) problems.push("no Devanagari text");
  } else {
    if (DEVANAGARI.test(text)) problems.push("Devanagari characters in English text");
    const hinglish = [...new Set((text.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => ROMANISED_HINDI.has(w)))];
    if (hinglish.length) problems.push(`Hindi words in English letters: ${hinglish.slice(0, 8).join(", ")}`);
  }
  return problems;
}

export const isPureLanguage = (text: string, lang: Lang, names: string[] = []) => languageProblems(text, lang, names).length === 0;

/** The instruction every LLM prompt carries. */
export function languageInstruction(lang: Lang): string {
  return lang === "hi"
    ? "Write ONLY in Hindi using the Devanagari script. Never write Hindi in English letters (no 'aapka', 'kitna'), and never " +
        "mix in English words or sentences. The only Latin-script words allowed are these acronyms: " +
        `${[...ALLOWED_LATIN_IN_HINDI].join(", ")}. Write numbers as digits.`
    : "Write ONLY in plain, simple English. Do not use any Hindi words, neither in Devanagari nor in English letters. Write numbers as digits.";
}

/** Pick the text for a language from a {hi, en} pair. */
export const pick = <T>(lang: Lang, hi: T, en: T): T => (lang === "hi" ? hi : en);
