import { describe, expect, it } from "vitest";
import { generateChecked } from "../../src/llm/checked.js";
import { buildAllowedSet, validateNumbers } from "../../src/llm/numberValidator.js";
import type { LLMProvider, TextRequest } from "../../src/llm/types.js";

const allowed = [8751, 59.3, 211478, 0.25, 25, 1.25];

describe("number validator", () => {
  it("accepts numbers that come from the engine (and their roundings)", () => {
    const text = "EMI ₹8,751 hai. Roz lagbhag 60 packet bechne honge. Loan ₹2,11,478 ya lagbhag 2.1 lakh ka.";
    const r = validateNumbers(text, allowed);
    expect(r.offending).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.found).toEqual(expect.arrayContaining([8751, 60, 211478, 210000]));
  });
  it("rejects a number the engine did not produce", () => {
    const r = validateNumbers("Aapki EMI ₹9,500 hogi.", allowed);
    expect(r.ok).toBe(false);
    expect(r.offending).toEqual([9500]);
  });
  it("catches Hindi number words and Devanagari digits", () => {
    expect(validateNumbers("EMI dedh lakh hogi", allowed).offending).toEqual([150000]);
    expect(validateNumbers("EMI ९५०० hogi", allowed).offending).toEqual([9500]);
    expect(validateNumbers("EMI ८७५१ hogi", allowed).ok).toBe(true);
  });
  it("allows small integers (week numbers, list items) but not when disabled", () => {
    expect(validateNumbers("Hafta 6 mein dhyan dein. 1. Pehla kaam", allowed).ok).toBe(true);
    expect(validateNumbers("Hafta 6", allowed, { smallIntMax: -1 }).ok).toBe(false);
  });
  it("percent forms of rates are allowed when the rate is in the set", () => {
    expect(validateNumbers("bikri 25% gir jaaye", allowed).ok).toBe(true);
    expect(validateNumbers("bikri 30% gir jaaye", allowed).ok).toBe(false);
  });
  it("allowed set includes plain roundings only", () => {
    const s = buildAllowedSet([211478]);
    expect(s).toEqual(expect.arrayContaining([211478, 211500, 211000, 210000, 200000]));
    expect(s).not.toContain(220000);
  });
  it("text with no numbers passes", () => {
    expect(validateNumbers("Aapka plan achha hai.", []).ok).toBe(true);
  });
});

function fakeLLM(outputs: string[]): LLMProvider & { calls: TextRequest[] } {
  const calls: TextRequest[] = [];
  return {
    name: "fake",
    supportsVision: false,
    calls,
    async text(req) {
      calls.push(req);
      const out = outputs.shift();
      if (out === "THROW") throw new Error("network");
      return out ?? "";
    },
    async structured() {
      throw new Error("unused");
    },
    async vision() {
      throw new Error("unused");
    },
  };
}

describe("generateChecked: reject and regenerate", () => {
  const request: TextRequest = { task: "verdict.explain", system: "s", prompt: "p", context: {} };
  it("regenerates when a draft has an invented number, and names it in the retry prompt", async () => {
    const llm = fakeLLM(["EMI ₹9,500 है।", "EMI ₹8,751 है।"]);
    const r = await generateChecked({ llm, request, lang: "hi", allowed, fallback: () => "fallback" });
    expect(r.text).toBe("EMI ₹8,751 है।");
    expect(r.attempts).toBe(2);
    expect(r.rejected[0].offending).toEqual([9500]);
    expect(llm.calls[1].prompt).toContain("9500");
  });
  it("falls back to the deterministic template when every draft is wrong or fails", async () => {
    const llm = fakeLLM(["EMI ₹9,500", "THROW", "EMI ₹9,999"]);
    const r = await generateChecked({ llm, request, lang: "en", allowed, fallback: () => "The EMI is ₹8,751." });
    expect(r.usedFallback).toBe(true);
    expect(r.text).toBe("The EMI is ₹8,751.");
  });
});

describe("negative engine values", () => {
  it("a loss computed as negative may be written without a sign", () => {
    expect(validateNumbers("Har mahine Rs 17,250 ka ghaata hoga.", [-17250]).ok).toBe(true);
    expect(validateNumbers("Har mahine Rs 17,500 ka ghaata hoga.", [-17250]).ok).toBe(false);
  });
});
