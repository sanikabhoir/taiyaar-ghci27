/** A time limit on every LLM call: a page or a chat reply never waits longer than this for the provider. */
import type { LLMProvider, StructuredRequest, TextRequest, VisionRequest } from "./types.js";

export class LlmTimeoutError extends Error {
  constructor(ms: number) {
    super(`the LLM did not answer within the time limit (${ms} ms)`);
  }
}

/** Run `call` for at most `ms`. The signal aborts the request itself; the race covers providers that ignore it. */
export async function withinLimit<T>(ms: number, call: (signal: AbortSignal) => Promise<T>, outer?: AbortSignal): Promise<T> {
  const ctl = new AbortController();
  const stop = () => ctl.abort(outer?.reason);
  if (outer?.aborted) stop();
  outer?.addEventListener("abort", stop, { once: true });
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_, reject) => {
    ctl.signal.addEventListener("abort", () => reject(ctl.signal.reason), { once: true });
    timer = setTimeout(() => ctl.abort(new LlmTimeoutError(ms)), Math.max(0, ms));
  });
  try {
    return await Promise.race([limit, call(ctl.signal)]);
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener("abort", stop);
  }
}

/** The same provider, with the time limit on each call. */
export function withTimeLimit(llm: LLMProvider, ms: number): LLMProvider {
  return {
    name: llm.name,
    supportsVision: llm.supportsVision,
    text: (req: TextRequest) => withinLimit(ms, (signal) => llm.text({ ...req, signal }), req.signal),
    structured: <T>(req: StructuredRequest<T>) => withinLimit(ms, (signal) => llm.structured({ ...req, signal }), req.signal),
    vision: <T>(req: VisionRequest<T>) => withinLimit(ms, (signal) => llm.vision({ ...req, signal }), req.signal),
  };
}
