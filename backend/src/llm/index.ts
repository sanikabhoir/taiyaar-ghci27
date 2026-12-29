/**
 * Provider selection by LLM_PROVIDER: "grok" (xAI Grok or Groq, whichever key is in .env) or "mock".
 * The mock provider is for automated tests; it is also the fallback when no key is present.
 */
import { budgetedFetch } from "../lib/budget.js";
import { getSettings } from "../settings.js";
import { MockLLM } from "./mock.js";
import "./mockHandlers.js";
import { withTimeLimit } from "./timeLimit.js";
import type { LLMProvider } from "./types.js";

let cached: LLMProvider | null = null;

export async function createLLM(): Promise<LLMProvider> {
  const s = getSettings();
  if (s.llmProvider === "grok") {
    if (s.llmEndpoint) {
      const { GrokLLM } = await import("./grok.js");
      return new GrokLLM(s.llmEndpoint, s.llmModel, s.llmVisionModel, budgetedFetch("llm", s.llmDailyLimit), undefined, s.llmBackupModels);
    }
    console.warn("LLM_PROVIDER=grok but no XAI_API_KEY, GROK_API_KEY or GROQ_API_KEY is set: using the mock provider.");
  } else if (s.llmProvider !== "mock") {
    console.warn(`LLM_PROVIDER=${s.llmProvider} is not supported (use grok or mock): using the mock provider.`);
  }
  return new MockLLM();
}

/** The provider in use; every call through it has the time limit (settings.llmTimeoutMs). */
export async function getLLM(): Promise<LLMProvider> {
  if (!cached) cached = await createLLM();
  return withTimeLimit(cached, getSettings().llmTimeoutMs);
}

export function setLLM(p: LLMProvider | null): void {
  cached = p;
}
