/** The provider's daily limit answers "try again in 14 minutes": waiting for it is pointless, so the template is used at once. */
import { expect, it, vi } from "vitest";
import { GrokLLM } from "../../src/llm/grok.js";

it("a long retry-after fails immediately, with one request", async () => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: { message: "requests per day" } }), { status: 429, headers: { "retry-after": "864" } }));
  const llm = new GrokLLM({ vendor: "groq", baseUrl: "http://x", apiKey: "k" }, "m", "", fetchMock as unknown as typeof fetch);
  const t = Date.now();
  await expect(llm.text({ task: "verdict.explain", system: "", prompt: "", context: {} })).rejects.toThrow(/429/);
  expect(Date.now() - t).toBeLessThan(500);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
