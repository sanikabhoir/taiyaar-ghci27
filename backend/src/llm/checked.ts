/**
 * Generate LLM text that must pass the number validator AND the language check. Rejected drafts are
 * regenerated (with the reason named); after `maxAttempts` the deterministic fallback (a code template
 * whose numbers come straight from the engine) is used instead. All attempts together get one time limit.
 */
import { type Lang, languageInstruction, languageProblems } from "../lib/lang.js";
import { getSettings } from "../settings.js";
import { LlmBusyError } from "./grok.js";
import { withinLimit } from "./timeLimit.js";
import { type ValidatorOptions, validateNumbers } from "./numberValidator.js";
import type { LLMProvider, TextRequest } from "./types.js";

export interface CheckedText {
  text: string;
  attempts: number;
  usedFallback: boolean;
  rejected: Array<{ text: string; offending: number[]; reason: string }>;
}

export async function generateChecked(opts: {
  llm: LLMProvider;
  request: TextRequest;
  /** The only language and script the text may use. */
  lang: Lang;
  /** Proper nouns she typed (her name, place) that may appear as written. */
  names?: string[];
  allowed: number[];
  fallback: () => string;
  maxAttempts?: number;
  validator?: ValidatorOptions;
  /** Extra acceptance rule (e.g. length); return a reason string to reject. */
  accept?: (text: string) => string | null;
}): Promise<CheckedText> {
  const max = opts.maxAttempts ?? 3;
  const rejected: CheckedText["rejected"] = [];
  const request = { ...opts.request, system: `${opts.request.system}\n\n${languageInstruction(opts.lang)}`, context: { ...opts.request.context, lang: opts.lang } };
  const limitMs = getSettings().llmTimeoutMs;
  const deadline = Date.now() + limitMs;
  let prompt = request.prompt;
  let attempts = 0;
  for (let attempt = 1; attempt <= max; attempt++) {
    const left = deadline - Date.now();
    if (left <= 0) break;
    attempts = attempt;
    let text: string;
    try {
      text = (await withinLimit(left, (signal) => opts.llm.text({ ...request, prompt, signal }))).trim();
    } catch (err) {
      console.warn(`LLM ${opts.request.task} failed (attempt ${attempt}):`, (err as Error).message);
      if (err instanceof LlmBusyError) break; // over its limit: the template at once, not two more refused calls
      continue;
    }
    const v = validateNumbers(text, opts.allowed, opts.validator);
    let reason = "";
    if (!text) reason = "it was empty";
    else if (!v.ok) reason = `it used numbers that are not in the data: ${v.offending.join(", ")}. Use ONLY numbers that appear in the data, written in digits`;
    else {
      const lang = languageProblems(text, opts.lang, opts.names);
      if (lang.length) reason = `${lang.join("; ")}. ${languageInstruction(opts.lang)}`;
      else reason = opts.accept?.(text) ?? "";
    }
    if (!reason) return { text, attempts: attempt, usedFallback: false, rejected };
    rejected.push({ text, offending: v.offending, reason });
    prompt = `${request.prompt}\n\nYour previous answer was rejected because ${reason}. Rewrite it.`;
  }
  return { text: opts.fallback(), attempts, usedFallback: true, rejected };
}
