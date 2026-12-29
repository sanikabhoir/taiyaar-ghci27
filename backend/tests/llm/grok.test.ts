import { z } from "zod";
import { describe, expect, it } from "vitest";
import { generateChecked } from "../../src/llm/checked.js";
import { GrokLLM, pickModel, stripFences } from "../../src/llm/grok.js";
import type { LlmEndpoint } from "../../src/settings.js";

const KEY = "test-key-not-real";
const xai: LlmEndpoint = { vendor: "xai", baseUrl: "https://api.x.ai/v1", apiKey: KEY };
const groq: LlmEndpoint = { vendor: "groq", baseUrl: "https://api.groq.com/openai/v1", apiKey: KEY };

function fakeFetch(handler: (url: string, body: Record<string, unknown> | null) => { status?: number; json: unknown }) {
  const calls: Array<{ url: string; body: Record<string, unknown> | null; headers: Record<string, string> }> = [];
  const f = (async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url, body, headers: (init?.headers ?? {}) as Record<string, string> });
    const r = handler(url, body);
    return new Response(JSON.stringify(r.json), { status: r.status ?? 200 });
  }) as unknown as typeof fetch;
  return { f, calls };
}
const reply = (content: string) => ({ json: { choices: [{ message: { content } }] } });

describe("Grok provider (offline, fake fetch)", () => {
  it("picks a model from the provider's own list, never a guessed name", () => {
    expect(pickModel("xai", ["grok-2-image", "grok-3", "grok-4-fast-non-reasoning", "grok-4"])).toMatch(/^grok-4/);
    expect(pickModel("groq", ["whisper-large-v3", "llama-3.1-8b-instant", "llama-3.3-70b-versatile", "openai/gpt-oss-120b"])).toBe("openai/gpt-oss-120b");
    expect(pickModel("groq", ["whisper-large-v3"])).toBeNull();
  });

  it("text: POST /chat/completions with the bearer key and the configured model", async () => {
    const { f, calls } = fakeFetch(() => reply(" नमस्ते "));
    const llm = new GrokLLM(xai, "grok-4", "", f);
    expect(await llm.text({ task: "verdict.explain", system: "S", prompt: "P", context: {} })).toBe("नमस्ते");
    expect(calls[0].url).toBe("https://api.x.ai/v1/chat/completions");
    expect(calls[0].headers.Authorization).toBe(`Bearer ${KEY}`);
    expect(calls[0].body).toMatchObject({ model: "grok-4", messages: [{ role: "system", content: "S" }, { role: "user", content: "P" }] });
    expect(llm.supportsVision).toBe(false);
  });

  it("no LLM_MODEL: asks GET /models first", async () => {
    const { f, calls } = fakeFetch((url) => (url.endsWith("/models") ? { json: { data: [{ id: "llama-3.3-70b-versatile" }] } } : reply("ok")));
    const llm = new GrokLLM(groq, "", "", f);
    await llm.text({ task: "checkin.fix", system: "S", prompt: "P", context: {} });
    expect(calls[0].url).toBe("https://api.groq.com/openai/v1/models");
    expect(calls[1].body!.model).toBe("llama-3.3-70b-versatile");
  });

  it("structured: xAI gets a JSON schema, Groq gets JSON mode with the schema in the prompt; fences are stripped", async () => {
    const schema = z.object({ value: z.number().nullable(), confidence: z.number() });
    const req = { task: "interview.extract" as const, system: "S", prompt: "P", context: {}, schema };
    const x = fakeFetch(() => reply('{"value": 3000, "confidence": 0.9}'));
    expect(await new GrokLLM(xai, "grok-4", "", x.f).structured(req)).toEqual({ value: 3000, confidence: 0.9 });
    expect((x.calls[0].body!.response_format as { type: string }).type).toBe("json_schema");
    const g = fakeFetch(() => reply('```json\n{"value": null, "confidence": 0}\n```'));
    expect(await new GrokLLM(groq, "m", "", g.f).structured(req)).toEqual({ value: null, confidence: 0 });
    expect(g.calls[0].body!.response_format).toEqual({ type: "json_object" });
    expect(String((g.calls[0].body!.messages as Array<{ content: string }>)[0].content)).toContain("JSON schema");
    expect(stripFences("```\n{}\n```")).toBe("{}");
  });

  it("errors never contain the key; vision only with a vision model", async () => {
    const { f } = fakeFetch(() => ({ status: 401, json: { error: { message: "Incorrect API key provided" } } }));
    let message = "";
    try {
      await new GrokLLM(xai, "grok-4", "", f).text({ task: "verdict.explain", system: "S", prompt: "P", context: {} });
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain("401");
    expect(message).not.toContain(KEY);
    const llm = new GrokLLM(xai, "grok-4", "", f);
    await expect(llm.vision({ task: "quotation.read", system: "S", prompt: "P", context: {}, image: Buffer.from("x"), mimeType: "image/png", schema: z.object({}) })).rejects.toThrow(/vision/);
    expect(new GrokLLM(xai, "grok-4", "vision-model", f).supportsVision).toBe(true);
  });

  it("waits and retries on a rate limit (429), and gpt-oss on Groq runs with low reasoning effort", async () => {
    let n = 0;
    const { f, calls } = fakeFetch(() => (++n === 1 ? { status: 429, json: { error: { message: "Rate limit reached" } } } : reply("ठीक है।")));
    const llm = new GrokLLM(groq, "openai/gpt-oss-120b", "", f, 0);
    expect(await llm.text({ task: "checkin.fix", system: "S", prompt: "P", context: {} })).toBe("ठीक है।");
    expect(calls).toHaveLength(2);
    expect(calls[1].body).toMatchObject({ reasoning_effort: "low", include_reasoning: false });
  });

  it("a model over its limit: the next one answers at once, and the full one is left alone until it is free", async () => {
    const { f, calls } = fakeFetch((_n, body) => (body?.model === "big" ? { status: 429, json: { error: { message: "limit" } } } : reply("ठीक है।")));
    const llm = new GrokLLM(groq, "big", "", f, 1000, ["small"]);
    const ask = () => llm.text({ task: "checkin.fix", system: "S", prompt: "P", context: {} });
    expect(await ask()).toBe("ठीक है।");
    expect(await ask()).toBe("ठीक है।");
    expect(calls.map((c) => c.body!.model)).toEqual(["big", "small", "small"]);
  });
  it("every model over its limit: the template, without trying three times", async () => {
    const { f, calls } = fakeFetch(() => ({ status: 429, json: { error: { message: "limit" } } }));
    const llm = new GrokLLM(groq, "big", "", f, 0.001, ["small"]);
    const out = await generateChecked({ llm, request: { task: "verdict.explain", system: "S", prompt: "P", context: {} }, lang: "en", allowed: [], fallback: () => "template" });
    expect(out).toMatchObject({ text: "template", usedFallback: true, attempts: 1 });
    expect(calls.length).toBeLessThanOrEqual(4);
  });

  it("an empty reply is an error, so the text is regenerated", async () => {
    const { f } = fakeFetch(() => reply("   "));
    await expect(new GrokLLM(xai, "grok-4", "", f).text({ task: "verdict.explain", system: "S", prompt: "P", context: {} })).rejects.toThrow(/empty/);
  });
});
