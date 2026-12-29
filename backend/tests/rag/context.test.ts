/**
 * Bug 2: scheme questions ignored her context. "I am asking about the scheme you suggested me" (her page
 * recommends PMEGP) got a generic Mudra answer, and the same Mudra source was listed three times.
 */
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { isPureLanguage } from "../../src/lib/lang.js";
import { getLLM } from "../../src/llm/index.js";
import type { LLMProvider } from "../../src/llm/types.js";
import { answerQuestion, type AskContext, resolveScheme, standaloneQuery } from "../../src/rag/answer.js";
import { HashEmbedder } from "../../src/rag/embed.js";
import { ingestFile, listSources } from "../../src/rag/ingest.js";
import { LocalCosineStore } from "../../src/rag/store.js";
import { getSettings } from "../../src/settings.js";
import { signUp } from "../helpers/auth.js";
import { clearTestDb, startTestDb, stopTestDb } from "../helpers/db.js";

const embedder = new HashEmbedder();
const mudraOnly = new LocalCosineStore();
let llm: LLMProvider;

beforeAll(async () => {
  await startTestDb();
  await clearTestDb();
  llm = await getLLM();
  const [doc] = listSources().filter((d) => d.id === "mudra_faq");
  await ingestFile(doc, path.join(getSettings().dataDir, "schemes", doc.file), embedder, mudraOnly);
});
afterAll(stopTestDb);

const meenaCtx = (over: Partial<AskContext> = {}): AskContext => ({
  profile: { businessType: "tailoring", area: "rural", gender: "female", socialCategory: "general" },
  recommended: "pmegp",
  eligible: ["pmegp"],
  mudraCategory: null,
  history: [],
  ...over,
});

describe("the question is resolved with her context", () => {
  it("'the scheme you suggested' means the recommended scheme on her page", () => {
    for (const q of ["I am asking about the scheme you suggested me", "Tell me more about this scheme", "आपने जो योजना सुझाई, उसके बारे में बताइए", "is yojana ke baare mein batao"]) {
      expect(resolveScheme(q, meenaCtx()), q).toBe("pmegp");
    }
    const sq = standaloneQuery("I am asking about the scheme you suggested me", meenaCtx(), "pmegp");
    expect(sq).toMatch(/PMEGP/);
    expect(sq).toMatch(/tailoring/);
    expect(sq).toMatch(/rural/);
    expect(sq).toMatch(/woman/);
  });

  it("a scheme she names explicitly wins over the recommendation", () => {
    expect(resolveScheme("Mudra mein Shishu ki limit kya hai?", meenaCtx())).toBe("mudra");
    expect(resolveScheme("मुद्रा लोन में कितनी सब्सिडी है?", meenaCtx())).toBe("mudra");
    expect(resolveScheme("Do I need FSSAI registration?", meenaCtx())).toBe("fssai");
  });

  it("a vague follow-up keeps the scheme of the last question in this box", () => {
    const ctx = meenaCtx({ history: [{ q: "What is the Kishor loan limit in Mudra?", a: "Up to 5 lakh." }] });
    expect(resolveScheme("and what documents do I need for it?", ctx)).toBe("mudra");
  });
});

describe("answers stay on the recommended scheme", () => {
  it("vague question, PMEGP recommended, no PMEGP guideline loaded: answer from scheme settings, labelled, never Mudra", async () => {
    const r = await answerQuestion("I am asking about the scheme you suggested me", { llm, embedder, store: mudraOnly, lang: "en", context: meenaCtx() });
    expect(r.scheme).toBe("pmegp");
    expect(r.source).toBe("settings");
    expect(r.answer).toContain("From scheme settings (not yet verified against the official document)");
    expect(r.answer).toMatch(/PMEGP/);
    expect(r.answer).not.toMatch(/Mudra|Kishor|Shishu/i);
    expect(r.citations.every((c) => !/mudra/i.test(c.docTitle))).toBe(true);
    expect(isPureLanguage(r.answer, "en")).toBe(true);
  });

  it("a specific PMEGP question uses the matching settings values for her (woman, rural)", async () => {
    const r = await answerQuestion("How much subsidy will I get in the scheme you suggested?", { llm, embedder, store: mudraOnly, lang: "en", context: meenaCtx() });
    expect(r.source).toBe("settings");
    expect(r.answer).toContain("35%");
    const hi = await answerQuestion("आपने जो योजना सुझाई उसमें कितनी सब्सिडी मिलेगी?", { llm, embedder, store: mudraOnly, lang: "hi", context: meenaCtx() });
    expect(hi.answer).toContain("योजना की सेटिंग से (अभी सरकारी दस्तावेज़ से जाँचा नहीं गया)");
    expect(hi.answer).toContain("35%");
    expect(isPureLanguage(hi.answer, "hi")).toBe(true);
  });

  it("Mudra recommended: the vague question is answered from the Mudra guideline", async () => {
    const r = await answerQuestion("Tell me about the loan limits of the scheme you suggested", {
      llm,
      embedder,
      store: mudraOnly,
      lang: "en",
      context: meenaCtx({ recommended: "mudra", eligible: ["mudra"], mudraCategory: "kishore" }),
    });
    expect(r.scheme).toBe("mudra");
    expect(r.source).toBe("checked"); // the limits were compared with the Mudra page
    expect(r.citations[0].docId).toBe("mudra_faq");
    expect(r.answer).toContain("₹5,00,000");
  });
});

describe("sources are shown once", () => {
  it("one entry per document, with its sections and pages merged", async () => {
    const r = await answerQuestion("Mudra loan Shishu Kishor Tarun limit subsidy security", { llm, embedder, store: mudraOnly, lang: "en", k: 6 });
    expect(r.citations.length).toBeGreaterThan(0);
    const titles = r.citations.map((c) => c.docTitle);
    expect(new Set(titles).size).toBe(titles.length);
    expect(r.citations[0].sections.length).toBeGreaterThan(1);
  });
});

describe("schemes API uses her saved profile", () => {
  it("a vague question from a PMEGP founder is answered about PMEGP", async () => {
    const app = createApp();
    const u = await signUp(app, { persona: "meena", lang: "en" });
    const r = await request(app).post("/api/schemes/ask").set(u.h).send({ question: "I am asking about the scheme you suggested me", founderId: u.fid, history: [] });
    expect(r.status).toBe(200);
    expect(r.body.scheme).toBe("pmegp");
    expect(r.body.answer).not.toMatch(/Mudra|Kishor/i);
    const titles = r.body.citations.map((c: { docTitle: string }) => c.docTitle);
    expect(new Set(titles).size).toBe(titles.length);
    // a follow-up about Mudra, named explicitly, is answered from the Mudra FAQ
    const m = await request(app)
      .post("/api/schemes/ask")
      .set(u.h)
      .send({ question: "What is the Kishor loan limit in Mudra?", founderId: u.fid, history: [{ q: "I am asking about the scheme you suggested me", a: r.body.answer }] });
    expect(m.body.scheme).toBe("mudra");
    expect(m.body.citations[0].sourceUrl).toBe("https://www.mudra.org.in/faq");
    // the quote is about the Kishor limit, not pulled towards eligibility text by her profile
    expect(m.body.answer).toMatch(/Kishor/);
  });
});
