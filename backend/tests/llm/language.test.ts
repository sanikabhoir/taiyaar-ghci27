import { afterEach, describe, expect, it } from "vitest";
import { languageInstruction, languageProblems } from "../../src/lib/lang.js";
import { generateChecked } from "../../src/llm/checked.js";
import { getLLM } from "../../src/llm/index.js";
import { overrideMock } from "../../src/llm/mock.js";
import type { LLMProvider, TextRequest } from "../../src/llm/types.js";
import { loadBenchmark, loadPersona } from "../../src/config/data.js";
import { paramsFromConfig } from "../../src/config/engineParams.js";
import { ProjectInputSchema } from "../../src/engine/types.js";
import { evaluateProject } from "../../src/engine/verdict.js";
import { explainVerdict } from "../../src/outputs/explain.js";
import type { ProjectFileDoc } from "../../src/db/repositories.js";

describe("language rules", () => {
  it("Hindi: Devanagari only, apart from standard acronyms", () => {
    expect(languageProblems("आपकी EMI ₹8,751 होगी; PMEGP में सब्सिडी मिलेगी।", "hi")).toEqual([]);
    expect(languageProblems("आपकी EMI ₹8,751 होगी, which is fine।", "hi")).not.toEqual([]);
    expect(languageProblems("Aapka kaam achha hai.", "hi")).not.toEqual([]);
    expect(languageProblems("PDF", "hi")).not.toEqual([]); // no Hindi at all
  });
  it("English: no Devanagari and no Hindi words in English letters", () => {
    expect(languageProblems("Your EMI will be ₹8,751.", "en")).toEqual([]);
    expect(languageProblems("Your EMI will be ₹8,751. शुक्रिया", "en")).not.toEqual([]);
    expect(languageProblems("Aapka kitna loan hai?", "en")).not.toEqual([]);
  });
  it("every prompt names the language and script", () => {
    expect(languageInstruction("hi")).toMatch(/Devanagari/);
    expect(languageInstruction("en")).toMatch(/English/);
  });
});

describe("a romanised-Hindi AI reply is rejected and regenerated", () => {
  const request: TextRequest = { task: "verdict.explain", system: "SYSTEM", prompt: "p", context: {} };
  function fake(outputs: string[]): LLMProvider & { calls: TextRequest[] } {
    const calls: TextRequest[] = [];
    return {
      name: "fake",
      supportsVision: false,
      calls,
      async text(req) {
        calls.push(req);
        return outputs.shift() ?? "";
      },
      async structured() {
        throw new Error("unused");
      },
      async vision() {
        throw new Error("unused");
      },
    };
  }

  it("Hindi mode: 'Aapki EMI…' is rejected, the retry gets the reason, the Devanagari reply is used", async () => {
    const llm = fake(["Aapki EMI ₹8,751 hogi, kisht samay par bhariye.", "आपकी EMI ₹8,751 होगी, किस्त समय पर भरिए।"]);
    const r = await generateChecked({ llm, request, lang: "hi", allowed: [8751], fallback: () => "fallback" });
    expect(r.text).toBe("आपकी EMI ₹8,751 होगी, किस्त समय पर भरिए।");
    expect(r.attempts).toBe(2);
    expect(r.rejected[0].reason).toMatch(/Devanagari|Latin|language/i);
    expect(llm.calls[0].system).toContain("Devanagari");
    expect(llm.calls[1].prompt).toMatch(/Devanagari|script|language/i);
  });

  it("English mode: a reply in Hindi is rejected; if it never comes right, the template is used", async () => {
    const llm = fake(["आपकी EMI ₹8,751 होगी।", "Aapka EMI theek hai.", "Your EMI is ₹8,751 lekin dhyan rakhiye."]);
    const r = await generateChecked({ llm, request, lang: "en", allowed: [8751], fallback: () => "Your EMI will be ₹8,751." });
    expect(r.usedFallback).toBe(true);
    expect(r.text).toBe("Your EMI will be ₹8,751.");
  });

  describe("through a real feature (verdict explanation, mock provider)", () => {
    afterEach(() => overrideMock("verdict.explain", null));
    it("romanised Hindi from the AI never reaches the screen", async () => {
      const input = ProjectInputSchema.parse(loadPersona("meena").project);
      const result = evaluateProject(input, paramsFromConfig(), loadBenchmark(input.businessType));
      const file: ProjectFileDoc = { founderId: "t", input, result, profile: { name: "Meena", education: "", location: "", existingLoans: false }, verdict: result.verdict, texts: {}, profileVersion: "t", plan: "suggested" };
      overrideMock("verdict.explain", () => "Aapka plan theek hai, chhota loan lijiye.");
      const out = await explainVerdict(await getLLM(), file, "hi");
      expect(languageProblems(out.text, "hi", ["Meena"])).toEqual([]);
      expect(out.text).not.toContain("Aapka");
    });
  });
});

describe("proper nouns she typed", () => {
  it("her own name may appear as written, nothing else in Latin script", () => {
    expect(languageProblems("Meena जी, आपकी योजना तैयार है।", "hi", ["Meena"])).toEqual([]);
    expect(languageProblems("Meena जी, your plan is ready।", "hi", ["Meena"])).not.toEqual([]);
    expect(languageProblems("मीना, your plan is ready.", "en", ["मीना"])).toEqual([]);
  });
});

describe("seen with the real model (Groq gpt-oss-120b)", () => {
  it("a stray character from another script is rejected", () => {
    expect(languageProblems("किशोर लोन 5 लाख तक का होता है。", "hi")).not.toEqual([]);
    expect(languageProblems("The Kishor loan is up to 5 lakh rupees。", "en")).not.toEqual([]);
    expect(languageProblems("किशोर लोन “५ लाख तक” का होता है।", "hi")).toEqual([]); // Devanagari digits and curly quotes are fine
  });
  it("internal codes never reach her", () => {
    expect(languageProblems("Mina, the result shows you are READY_WITH_SMALLER_LOAN.", "en")).not.toEqual([]);
    expect(languageProblems("Your EMI and DSCR are fine.", "en")).toEqual([]);
  });
});
