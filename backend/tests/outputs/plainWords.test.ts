/**
 * Browser-test findings on the texts: the verdict stayed English after switching to Hindi (C11), the Hindi
 * summary used English words in Hindi letters and showed her name two ways (C12), "Rs" and "₹" were mixed
 * (C13), jargon like "DSCR" and "12.71 times the instalment" (C15), and the loan figure (A1/A2).
 */
import request from "supertest";
import { extractText, getDocumentProxy } from "unpdf";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { loadBenchmark } from "../../src/config/data.js";
import { paramsFromConfig } from "../../src/config/engineParams.js";
import type { ProjectFileDoc } from "../../src/db/repositories.js";
import { type ProjectInputRaw, ProjectInputSchema } from "../../src/engine/types.js";
import { evaluateProject } from "../../src/engine/verdict.js";
import type { LLMProvider } from "../../src/llm/types.js";
import { handoverBriefPdf } from "../../src/outputs/brief.js";
import { audioSummary, explainVerdict, summaryTemplate, verdictTemplate } from "../../src/outputs/explain.js";
import { keyFacts } from "../../src/outputs/facts.js";
import { projectReportPdf } from "../../src/outputs/report.js";
import { buildTodo } from "../../src/services/checklist.js";
import { signUp } from "../helpers/auth.js";
import { startTestDb, stopTestDb } from "../helpers/db.js";
import { saveSampleFile } from "../../src/services/projectFile.js";

const MEENA_TEST: ProjectInputRaw = {
  scheme: "pmegp", businessType: "tailoring", sector: "manufacturing", activity: "stitching blouses and kurtis", area: "rural", age: 32, gender: "female",
  capexItems: [{ name: "Sewing machines", amount: 36000, kind: "machine" }, { name: "Overlock machine", amount: 15000, kind: "machine" }, { name: "Cutting table and furniture", amount: 8000, kind: "furniture" }],
  pricePerUnit: 350, rawMaterialPerUnit: 120, expectedUnitsPerDay: 5, dailyCapacity: 8, monthlyRent: 2500, monthlyWages: 0, monthlyUtilities: 600, monthlyOtherFixed: 300, monthlyHouseholdDrawings: 5000,
};
function file(raw: ProjectInputRaw = MEENA_TEST, name = "Meena Test"): ProjectFileDoc {
  const input = ProjectInputSchema.parse(raw);
  const result = evaluateProject(input, paramsFromConfig(), loadBenchmark(input.businessType));
  return { founderId: "t", input, result, profile: { name, education: "", location: "", existingLoans: false }, verdict: result.verdict, texts: {}, profileVersion: "t", plan: "full" };
}
const HINDI_JARGON = /मोराटोरियम|यूनिट|DSCR|डीएससीआर|\bRs\b|गुना|कैश ?फ़?्लो/;
const ENGLISH_JARGON = /\bDSCR\b|moratorium|cash flow|times the instalment|\bRs\b/i;
const todo = (f: ProjectFileDoc, lang: "hi" | "en") => buildTodo(f.input, f.result).map((t) => (lang === "hi" ? t.whereHi : t.whereEn));

describe("A1/A2 + C15: the verdict in plain words with the full loan", () => {
  it("English: the full bank loan in ₹, what she keeps each month, and no jargon", () => {
    const t = verdictTemplate(keyFacts(file()), "en");
    expect(t).toContain("₹73,530");
    expect(t).not.toContain("67,980 under");
    expect(t).toMatch(/you keep about ₹[\d,]+ a month/);
    expect(t).toMatch(/instalment is ₹[\d,]+/);
    expect(t).not.toMatch(ENGLISH_JARGON);
  });
  it("Hindi: plain Hindi, ₹, and her name exactly as she typed it", () => {
    const t = verdictTemplate(keyFacts(file()), "hi");
    expect(t).toContain("Meena Test जी");
    expect(t).toContain("₹73,530");
    expect(t).not.toMatch(HINDI_JARGON);
  });
  it("a READY plan with a late-start risk says so in the verdict", () => {
    const f = keyFacts(file({ ...MEENA_TEST, assumptions: { workingCapitalMonths: 0 } }));
    expect(f.verdict).toBe("READY");
    expect(f.risks).toHaveLength(1);
    expect(verdictTemplate(f, "en")).toMatch(/one risk/i);
    expect(verdictTemplate(f, "hi")).toMatch(/एक जोखिम/);
  });
});

describe("C12/C13/C15: the spoken summary", () => {
  it("Hindi: 'शुरू के 6 महीने सिर्फ़ ब्याज', the subsidy held by the bank, ₹ only, no English words in Hindi letters", () => {
    const f = file();
    const t = summaryTemplate(keyFacts(f), todo(f, "hi"), "hi");
    expect(t).toContain("शुरू के 6 महीने सिर्फ़ ब्याज");
    expect(t).toContain("₹73,530");
    expect(t).toContain("₹46,440");
    expect(t).toContain("नमस्ते Meena Test जी");
    expect(t).not.toMatch(HINDI_JARGON);
    expect(t).toMatch(/कपड़े/);
  });
  it("English: plain words and the effective loan line", () => {
    const f = file();
    const t = summaryTemplate(keyFacts(f), todo(f, "en"), "en");
    expect(t).toMatch(/kept by the bank for 3 years/);
    expect(t).toContain("₹46,440");
    expect(t).toMatch(/garments a day/);
    expect(t).not.toMatch(ENGLISH_JARGON);
  });
  it("a model draft with jargon or her name in another script is rejected; the name stays as typed", async () => {
    const bad: LLMProvider = {
      name: "fake", available: true,
      text: async () => "मीना टेस्ट जी, आपकी योजना तैयार है। मोराटोरियम के बाद किस्त भरनी है।",
      json: async () => ({}),
    } as unknown as LLMProvider;
    const out = await explainVerdict(bad, file(), "hi");
    expect(out.usedFallback).toBe(true);
    expect(out.text).toContain("Meena Test जी");
    expect(out.text).not.toContain("मीना टेस्ट");
    const s = await audioSummary(bad, file(), "hi");
    expect(s.text).toContain("Meena Test");
    expect(s.text).not.toMatch(HINDI_JARGON);
  });
});

describe("C13: PDFs use ₹ (the embedded font has the glyph)", () => {
  it("project report and handover brief: ₹ amounts, no 'Rs'", async () => {
    const f = file();
    for (const lang of ["en", "hi"] as const) {
      for (const buf of [await projectReportPdf(f, { isSample: false, generatedAt: new Date(), lang }), await handoverBriefPdf(f, { isSample: false, generatedAt: new Date(), lang }, { quotation: null, rehearsal: null })]) {
        const text = ((await extractText(await getDocumentProxy(new Uint8Array(buf)), { mergePages: true })).text as string);
        expect(text).toContain("₹");
        expect(text).not.toMatch(/\bRs\b/);
        expect(text).toMatch(/73,530/);
      }
    }
  });
});

describe("C11: the verdict follows the language on screen, every time", () => {
  beforeAll(startTestDb);
  afterAll(stopTestDb);
  it("switching to Hindi gives the Hindi verdict even before her saved language changes", async () => {
    const app = createApp();
    const { h, fid } = await signUp(app, { lang: "en" });
    await saveSampleFile(fid, "sunita");
    const en = await request(app).get(`/api/project/${fid}`).set(h);
    expect(en.body.explanation).toMatch(/[A-Za-z]/);
    // the screen switched to Hindi; the PATCH /api/me may not have arrived yet
    const hi = await request(app).get(`/api/project/${fid}`).set({ ...h, "X-Taiyaar-Lang": "hi" });
    expect(hi.body.lang).toBe("hi");
    expect(hi.body.explanation).toMatch(/[ऀ-ॿ]/);
    expect(hi.body.explanation).not.toMatch(/your plan|loan of/i);
  });
});

describe("a plan that loses money", () => {
  const at = (over: Record<string, unknown>) => {
    const base = file();
    const input = ProjectInputSchema.parse({ ...base.input, ...over });
    const result = evaluateProject(input, paramsFromConfig(), null);
    return { ...base, input, result, verdict: result.verdict, plan: "full" as const };
  };
  it.each([["loses money", { expectedUnitsPerDay: 1 }], ["keeps less than the instalment", { expectedUnitsPerDay: 4, pricePerUnit: 170, monthlyHouseholdDrawings: 0 }]])("%s: never 'you keep ₹-…' or 'you can pay it'", (_name, over) => {
    const f = at(over);
    expect(f.verdict).not.toBe("READY");
    for (const lang of ["hi", "en"] as const) {
      const t = `${verdictTemplate(keyFacts(f), lang)} ${summaryTemplate(keyFacts(f), todo(f, lang), lang)}`;
      expect(t).not.toMatch(/₹-|-₹/);
      expect(t).not.toMatch(/you can pay it|भर सकती हैं/);
      expect(t).not.toMatch(lang === "hi" ? HINDI_JARGON : ENGLISH_JARGON);
    }
  });
});
