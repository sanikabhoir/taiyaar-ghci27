/**
 * The verdict and summary texts, built by code from the engine's numbers. With AI_REWRITES=true the LLM rewords
 * them in the background, once per language and profile version. This is off by default: even with every number
 * checked, a reworded sentence can say something slightly wrong about her loan.
 * Nothing here makes a request wait for the LLM.
 */
import { projects, type ProjectFileDoc, type StoredText, type TextKind } from "../db/repositories.js";
import type { Lang } from "../lib/lang.js";
import { getLLM } from "../llm/index.js";
import { getSettings } from "../settings.js";
import { audioSummary, explainVerdict, templateText } from "../outputs/explain.js";

/** The LLM was busy and the template was stored: try again when a page is opened after this time. */
const RETRY_TEMPLATE_MS = 10 * 60_000;

/** Texts being written now (file version, language, kind), so many requests cause one LLM call. */
const running = new Map<string, Promise<void>>();

async function write(file: ProjectFileDoc, lang: Lang, kind: TextKind) {
  try {
    const out = await (kind === "verdict" ? explainVerdict : audioSummary)(await getLLM(), file, lang);
    await projects.setText(file.founderId, file.profileVersion, lang, kind, { text: out.text, source: out.usedFallback ? "template" : "llm", at: new Date() });
  } catch (err) {
    console.warn(`writing the ${kind} text failed:`, (err as Error).message); // the template stays in use
  }
}

function writeInBackground(file: ProjectFileDoc, lang: Lang, kind: TextKind): Promise<void> {
  const key = `${file.founderId}|${file.profileVersion}|${lang}|${kind}`;
  let job = running.get(key);
  if (!job) {
    job = write(file, lang, kind).finally(() => running.delete(key));
    running.set(key, job);
  }
  return job;
}

/** The text to show now. Never waits for the LLM. */
export function textNow(file: ProjectFileDoc, lang: Lang, kind: TextKind): Pick<StoredText, "text" | "source"> {
  if (!getSettings().aiRewrites) return { text: templateText(file, lang, kind), source: "template" };
  const stored = file.texts[lang]?.[kind];
  const due = !stored || (stored.source === "template" && Date.now() - new Date(stored.at).getTime() > RETRY_TEMPLATE_MS);
  if (due) void writeInBackground(file, lang, kind);
  return stored ?? { text: templateText(file, lang, kind), source: "template" };
}

/** After a save: write both texts in her language, one after the other (kinder to the provider's rate limit). */
export function prepareTexts(file: ProjectFileDoc, lang: Lang): void {
  if (!getSettings().aiRewrites) return;
  void writeInBackground(file, lang, "verdict").then(() => writeInBackground(file, lang, "summary"));
}
