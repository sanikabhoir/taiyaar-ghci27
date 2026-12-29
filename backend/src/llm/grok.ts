/**
 * Grok provider over the OpenAI-compatible chat-completions API. Works with both:
 *  - xAI Grok  (https://api.x.ai/v1, key XAI_API_KEY or GROK_API_KEY)
 *  - Groq      (https://api.groq.com/openai/v1, key GROQ_API_KEY)
 * The model comes from LLM_MODEL. If it is empty, the model is picked from the provider's own
 * /models list (never guessed), and the choice is logged so it can be pinned in .env.
 * Structured output: xAI gets a JSON schema (response_format json_schema); Groq gets JSON mode with
 * the schema in the prompt. Either way the reply is validated with Zod.
 * The API key is only ever sent in the Authorization header; it is never logged or put in errors.
 */
import { z } from "zod";
import type { LlmEndpoint } from "../settings.js";
import type { LLMProvider, StructuredRequest, TextRequest, VisionRequest } from "./types.js";

type FetchLike = typeof fetch;
type Content = string | Array<{ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } }>;

/** Preference order when LLM_MODEL is not set: the first id the provider actually lists wins. */
const PREFERRED: Record<LlmEndpoint["vendor"], RegExp[]> = {
  xai: [/^grok-4[.\d-]*(-fast)?(-non-reasoning)?$/, /^grok-4/, /^grok-3$/, /^grok/],
  groq: [/^openai\/gpt-oss-120b$/, /^llama-3\.3-70b-versatile$/, /^openai\/gpt-oss-20b$/, /^llama/],
};
const NOT_CHAT = /image|imagine|video|vision|voice|whisper|tts|guard|embed|build/i;

export function pickModel(vendor: LlmEndpoint["vendor"], ids: string[]): string | null {
  const chat = ids.filter((id) => !NOT_CHAT.test(id)).sort().reverse(); // newest version first
  for (const re of PREFERRED[vendor]) {
    const hit = chat.find((id) => re.test(id));
    if (hit) return hit;
  }
  return chat[0] ?? null;
}

/** The provider refused because of a rate or daily limit: asking again at once is pointless. */
export class LlmBusyError extends Error {}

/** The longest wait (seconds) worth making before trying again. */
const MAX_WAIT_S = 3;

export class GrokLLM implements LLMProvider {
  readonly name: string;
  readonly supportsVision: boolean;
  private model: string | null;

  constructor(
    private endpoint: LlmEndpoint,
    model: string,
    private visionModel: string,
    private fetchImpl: FetchLike = fetch,
    /** ms per second of retry-after (tests use 0) */
    private retryDelayMs = 1000,
    /** Used in this order while the main model is over its limit (each model has its own). */
    private backups: string[] = [],
  ) {
    this.name = `grok:${endpoint.vendor}`;
    this.model = model || null;
    this.supportsVision = Boolean(visionModel);
  }

  private headers() {
    return { Authorization: `Bearer ${this.endpoint.apiKey}`, "Content-Type": "application/json" };
  }

  /** Model ids the key can use (GET /models). */
  async listModels(): Promise<string[]> {
    const res = await this.fetchImpl(`${this.endpoint.baseUrl}/models`, { headers: this.headers() });
    const body = (await res.json().catch(() => ({}))) as { data?: Array<{ id: string }>; error?: unknown };
    if (!res.ok) throw new Error(`${this.endpoint.vendor} /models failed: HTTP ${res.status}`);
    return (body.data ?? []).map((m) => m.id);
  }

  async resolveModel(): Promise<string> {
    if (this.model) return this.model;
    const picked = pickModel(this.endpoint.vendor, await this.listModels());
    if (!picked) throw new Error(`${this.endpoint.vendor}: no chat model in /models`);
    console.warn(`LLM_MODEL is not set: using "${picked}" from the ${this.endpoint.vendor} models list. Put LLM_MODEL=${picked} in .env to pin it.`);
    this.model = picked;
    return picked;
  }

  /** model -> the time until which it is over its limit. */
  private busyUntil = new Map<string, number>();

  private async call(system: string, content: Content, schema?: z.ZodType<unknown>, model?: string, signal?: AbortSignal): Promise<string> {
    const main = model ?? (await this.resolveModel());
    const models = model ? [model] : [main, ...this.backups.filter((m) => m !== main)];
    const free = models.filter((m) => (this.busyUntil.get(m) ?? 0) <= Date.now());
    let busy: LlmBusyError = new LlmBusyError(`${this.endpoint.vendor}: every model is over its limit`);
    for (const m of free) {
      try {
        // with another model to try there is no reason to wait for this one
        return await this.callModel(m, system, content, schema, signal, m !== free.at(-1));
      } catch (err) {
        if (!(err instanceof LlmBusyError)) throw err;
        busy = err;
      }
    }
    throw busy;
  }

  private async callModel(useModel: string, system: string, content: Content, schema: z.ZodType<unknown> | undefined, signal: AbortSignal | undefined, another: boolean): Promise<string> {
    const jsonSchema = schema ? (z.toJSONSchema(schema) as Record<string, unknown>) : null;
    const xai = this.endpoint.vendor === "xai";
    const sys = jsonSchema && !xai ? `${system}\n\nReply with ONE JSON object that matches this JSON schema:\n${JSON.stringify(jsonSchema)}` : system;
    const body: Record<string, unknown> = {
      model: useModel,
      temperature: 0.2,
      messages: [
        { role: "system", content: sys },
        { role: "user", content },
      ],
    };
    // gpt-oss on Groq is a reasoning model: low effort keeps replies fast, cheap and non-empty
    if (!xai && /gpt-oss/.test(useModel)) Object.assign(body, { reasoning_effort: "low", include_reasoning: false });
    if (jsonSchema) body.response_format = xai ? { type: "json_schema", json_schema: { name: "output", schema: jsonSchema, strict: false } } : { type: "json_object" };
    let res = await this.fetchImpl(`${this.endpoint.baseUrl}/chat/completions`, { method: "POST", headers: this.headers(), body: JSON.stringify(body), signal });
    // rate limit / busy: wait as the provider asks if it is short, at most twice
    for (let retry = 0; retry < 2 && (res.status === 429 || res.status === 503); retry++) {
      const asked = Number(res.headers.get("retry-after"));
      if (another || asked > MAX_WAIT_S) break; // e.g. the daily limit ("try again in 14 minutes"): no use waiting
      const wait = asked || 2 * (retry + 1);
      await new Promise((r) => setTimeout(r, wait * this.retryDelayMs));
      signal?.throwIfAborted();
      res = await this.fetchImpl(`${this.endpoint.baseUrl}/chat/completions`, { method: "POST", headers: this.headers(), body: JSON.stringify(body), signal });
    }
    const json = (await res.json().catch(() => ({}))) as {
      choices?: Array<{ message?: { content?: string | null; refusal?: string | null } }>;
      error?: { message?: string } | string;
    };
    if (!res.ok) {
      const msg = typeof json.error === "string" ? json.error : (json.error?.message ?? "");
      if (res.status === 429) this.busyUntil.set(useModel, Date.now() + (Number(res.headers.get("retry-after")) || 5) * this.retryDelayMs);
      const Failure = res.status === 429 || res.status === 503 ? LlmBusyError : Error;
      throw new Failure(`${this.endpoint.vendor} HTTP ${res.status}${msg ? `: ${msg.slice(0, 200)}` : ""}`);
    }
    const choice = json.choices?.[0]?.message;
    if (choice?.refusal) throw new Error("model declined the request");
    const text = (choice?.content ?? "").trim();
    if (!text) throw new Error("model returned an empty reply");
    return text;
  }

  async text(req: TextRequest): Promise<string> {
    return this.call(req.system, req.prompt, undefined, undefined, req.signal);
  }

  async structured<T>(req: StructuredRequest<T>): Promise<T> {
    const raw = await this.call(req.system, req.prompt, req.schema as z.ZodType<unknown>, undefined, req.signal);
    return req.schema.parse(JSON.parse(stripFences(raw)));
  }

  async vision<T>(req: VisionRequest<T>): Promise<T> {
    if (!this.visionModel) throw new Error("vision is not configured (LLM_VISION_MODEL is empty)");
    const raw = await this.call(
      req.system,
      [
        { type: "image_url", image_url: { url: `data:${req.mimeType};base64,${req.image.toString("base64")}` } },
        { type: "text", text: req.prompt },
      ],
      req.schema as z.ZodType<unknown>,
      this.visionModel,
      req.signal,
    );
    return req.schema.parse(JSON.parse(stripFences(raw)));
  }
}

/** Some models wrap JSON in ``` fences even in JSON mode. */
export const stripFences = (s: string) => s.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
