import fs from "node:fs";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { listPersonas } from "../../src/config/data.js";
import { paramsFromConfig } from "../../src/config/engineParams.js";
import { runEngine } from "../../src/engine/index.js";
import type { ProjectInputRaw } from "../../src/engine/types.js";
import { isPureLanguage } from "../../src/lib/lang.js";
import { getLLM } from "../../src/llm/index.js";
import type { LLMProvider } from "../../src/llm/types.js";
import { answerQuestion, bestSentences, hasGroundedQuote } from "../../src/rag/answer.js";
import { chunkPages, isHeading } from "../../src/rag/chunk.js";
import { HashEmbedder, MiniLmEmbedder, miniLmCached, normalizeForMatch } from "../../src/rag/embed.js";
import { htmlToText, pdfPages } from "../../src/rag/extract.js";
import { ensureIngested, ingestAll, ingestFile, listSources } from "../../src/rag/ingest.js";
import { keywordScore, LocalCosineStore } from "../../src/rag/store.js";
import { buildChecklist, buildTodo, configRules } from "../../src/services/checklist.js";
import { getSettings } from "../../src/settings.js";
import { clearTestDb, startTestDb, stopTestDb } from "../helpers/db.js";
import { signUp } from "../helpers/auth.js";
import { TEST_SECTIONS, writeTestPdfReady } from "../helpers/testPdf.js";

const embedder = new HashEmbedder();
const store = new LocalCosineStore();
let llm: LLMProvider;
let pdfPath: string;

beforeAll(async () => {
  await startTestDb();
  llm = await getLLM();
  pdfPath = await writeTestPdfReady();
  await ingestFile({ file: "test_scheme.pdf", id: "test_scheme", title: "Test Scheme Guidelines (fictional fixture)", url: "test://fixture", official: false }, pdfPath, embedder, store);
});
afterAll(stopTestDb);

const QUESTIONS: Array<[string, number]> = [
  ["Is yojana mein kitni umar ke applicant apply kar sakte hain? Eligibility kya hai?", 1],
  ["Service unit ke liye maximum project cost ceiling kitni hai?", 2],
  ["Margin money grant kitna milta hai?", 3],
  ["Beneficiary ko own contribution kitna lagana padega?", 4],
  ["Entrepreneurship training kitne din ki hoti hai?", 5],
  ["Udyam registration ka certificate kaise milega, kya iska paisa lagta hai?", 6],
  ["Namkeen papad ke liye food safety registration chahiye kya?", 7],
  ["Kaun si activities negative list mein hain, kya tobacco ya liquor allowed hai?", 8],
  ["Kaun kaun se documents submit karne honge?", 9],
  ["Loan ki monthly instalments ka repayment period kitna hai?", 10],
  ["Moratorium period kitne mahine ka hai?", 11],
  ["Kya main apni pasand ki bank branch choose kar sakti hoon?", 12],
  ["Online application process kaise hota hai?", 13],
  ["Grievance ya complaint kahan karein agar delay ho?", 14],
  ["Women entrepreneurs ke liye special provisions kya hain?", 15],
];

describe("chunking and extraction", () => {
  it("extracts PDF pages and chunks by section heading with page numbers", async () => {
    const pages = await pdfPages(fs.readFileSync(pdfPath));
    expect(pages).toHaveLength(3);
    const chunks = chunkPages(pages);
    for (const s of TEST_SECTIONS) expect(chunks.map((c) => c.section)).toContain(s.heading);
    expect(chunks.find((c) => c.section.startsWith("12."))!.page).toBe(3);
    expect(chunks.find((c) => c.section.startsWith("1."))!.page).toBe(1);
  });
  it("heading detection", () => {
    expect(isHeading("4. WHAT ARE THE OFFERINGS OF MUDRA? HOW WILL MUDRA FUNCTION?")).toBe(true);
    expect(isHeading("CHAPTER 3 MARGIN MONEY")).toBe(true);
    expect(isHeading("The loan is repaid in equal monthly instalments over a period of five to seven years and more text here.")).toBe(false);
    expect(isHeading("abc")).toBe(false);
  });
  it("splits very long sections but keeps the heading", () => {
    const long = "1. LONG SECTION\n" + "This is a sentence about rules. ".repeat(200);
    const chunks = chunkPages([{ page: 1, text: long }], { maxChars: 500 });
    expect(chunks.length).toBeGreaterThan(3);
    expect(chunks.every((c) => c.section === "1. LONG SECTION")).toBe(true);
  });
  it("HTML to text removes scripts and keeps line breaks", () => {
    expect(htmlToText("<script>x()</script><p>One &amp; two</p><p>Three</p>")).toBe("One & two\nThree");
  });
});

describe("retrieval: 15 hand-written questions find the right section", () => {
  for (const [q, n] of QUESTIONS) {
    it(`Q${n}: ${q}`, async () => {
      const r = await answerQuestion(q, { llm, embedder, store, lang: "en" });
      expect(r.found).toBe(true);
      expect(r.citations.length).toBeGreaterThan(0);
      expect(r.citations[0].section!.startsWith(`${n}.`)).toBe(true);
      expect(r.citations[0].docTitle).toContain("Test Scheme");
      expect(r.citations[0].page).not.toBeNull();
      expect(r.answer).toContain("“");
      expect(r.crossLanguage).toBe(false);
      expect(hasGroundedQuote(r.answer, [TEST_SECTIONS[n - 1].body])).toBe(true);
    });
  }
});

describe("no answer found", () => {
  it.each(["Cricket match ka score kya hai?", "Mausam kaisa rahega kal?", "Biryani ki recipe batao"])("%s", async (q) => {
    const r = await answerQuestion(q, { llm, embedder, store, lang: "en" });
    expect(r.found).toBe(false);
    expect(r.answer).toBe("The scheme guidelines do not answer this question; please ask the DIC office.");
    expect(r.citations).toEqual([]);
    const hi = await answerQuestion(q, { llm, embedder, store, lang: "hi" });
    expect(hi.answer).toBe("इस सवाल का जवाब योजना के दिशानिर्देशों में नहीं मिला; DIC कार्यालय से पूछें।");
  });
});

describe("answers are given only in her language", () => {
  const q = "Margin money grant kitna milta hai?";
  it("Hindi mode with an English-only guideline: no English quote on screen, the source is still cited", async () => {
    const r = await answerQuestion(q, { llm, embedder, store, lang: "hi" });
    expect(r.found).toBe(true);
    expect(r.crossLanguage).toBe(true);
    expect(isPureLanguage(r.answer, "hi")).toBe(true);
    expect(r.citations[0].section!.startsWith("3.")).toBe(true);
  });
  it("Hindi mode: a real-LLM translation in Devanagari is kept; one in romanised Hindi is rejected", async () => {
    const good: LLMProvider = { ...llm, name: "translator", text: async () => "दिशानिर्देश के अनुसार परियोजना लागत का 30% सरकारी सहायता के रूप में बैंक के पास रखा जाता है।" };
    const r = await answerQuestion(q, { llm: good, embedder, store, lang: "hi" });
    expect(r.usedFallback).toBe(false);
    expect(r.answer).toContain("30%");
    const roman: LLMProvider = { ...llm, name: "roman", text: async () => "Project cost ka 30% grant bank ke paas rakha jaata hai." };
    const r2 = await answerQuestion(q, { llm: roman, embedder, store, lang: "hi" });
    expect(r2.usedFallback).toBe(true);
    expect(isPureLanguage(r2.answer, "hi")).toBe(true);
  });
});

describe("grounding guards on real-LLM answers", () => {
  const q = "Margin money grant kitna milta hai?";
  it("an answer with an invented number is replaced by the extractive quote", async () => {
    const liar: LLMProvider = { ...llm, name: "liar", text: async () => "You get a “margin money grant of 30 percent of the project cost” and a 45 percent bonus." };
    const r = await answerQuestion(q, { llm: liar, embedder, store, lang: "en" });
    expect(r.usedFallback).toBe(true);
    expect(r.answer).not.toContain("45");
    expect(r.citations[0].section!.startsWith("3.")).toBe(true);
  });
  it("an answer without a verbatim quote is replaced by the extractive quote", async () => {
    const vague: LLMProvider = { ...llm, name: "vague", text: async () => "There is a grant; talk to the DIC." };
    const r = await answerQuestion(q, { llm: vague, embedder, store, lang: "en" });
    expect(r.usedFallback).toBe(true);
    expect(r.answer).toContain("The guideline says");
  });
  it("a grounded answer is kept", async () => {
    const good: LLMProvider = { ...llm, name: "good", text: async () => "The guideline says: “A margin money grant of 30 percent of the project cost is placed with the financing bank”." };
    const r = await answerQuestion(q, { llm: good, embedder, store, lang: "en" });
    expect(r.usedFallback).toBe(false);
  });
  it("helpers", () => {
    expect(bestSentences("training days", "Intro sentence here. The training lasts nine days in total. Other text follows here.", 1)).toEqual(["The training lasts nine days in total."]);
    expect(keywordScore("", "x")).toBe(0);
    expect(keywordScore("kishore loan", "Kishor covering loans")).toBeGreaterThan(0.25); // stem match
    expect(keywordScore("kishore loan", "Kishor loan")).toBeGreaterThan(0.75);
  });
});

describe("real official source: Mudra FAQ (mudra.org.in)", () => {
  it("ingests the saved page and answers the Kishor limit question with a citation", async () => {
    const mudraStore = new LocalCosineStore();
    const [doc] = listSources().filter((d) => d.id === "mudra_faq");
    const n = await ingestFile(doc, path.join(getSettings().dataDir, "schemes", doc.file), embedder, mudraStore);
    expect(n).toBeGreaterThan(10);
    const r = await answerQuestion("Mudra mein Shishu Kishor Tarun loan ki limit kya hai?", { llm, embedder, store: mudraStore, lang: "en" });
    expect(r.found).toBe(true);
    expect(r.citations[0].docTitle).toContain("Mudra");
    expect(r.citations[0].official).toBe(true);
    expect(r.answer).toMatch(/Kishor/);
    expect(/[\u0900-\u097F]/.test(r.answer)).toBe(false); // the quote is verbatim English (scheme names like "Yojana" included)
    // In Hindi mode, the Hindi text on the same official page is quoted
    const sub = await answerQuestion("क्या प्रधानमंत्री मुद्रा योजना में कोई सब्सिडी है?", { llm, embedder, store: mudraStore, lang: "hi", titlesHi: { mudra_faq: "मुद्रा: सवाल-जवाब" } });
    expect(sub.found).toBe(true);
    expect(sub.crossLanguage).toBe(false);
    expect(sub.answer).toContain("कोई सब्सिडी नहीं है");
    expect(sub.citations[0].docTitleHi).toBe("मुद्रा: सवाल-जवाब");
    const sec = await answerQuestion("मुद्रा ऋण के लिए कौन सी प्रतिभूति जमा करनी होती है?", { llm, embedder, store: mudraStore, lang: "hi" });
    expect(sec.answer).toContain("प्रतिभूति");
  });
  it("normalisation keeps Devanagari vowel signs (matras)", () => {
    expect(normalizeForMatch("सब्सिडी?")).toBe("सब्सिडी");
    expect(keywordScore("सब्सिडी", "कोई सब्सिडी नहीं है")).toBe(1);
  });
});

describe("ingest all + ensureIngested", () => {
  it("reports missing official files instead of inventing them, and skips re-ingest when up to date", async () => {
    await clearTestDb();
    const s = new LocalCosineStore();
    const report = await ingestAll(undefined, embedder, s);
    expect(report.ingested.map((d) => d.id)).toEqual(["mudra_faq", "pmegp_guidelines"]);
    expect(report.missing).toEqual(expect.arrayContaining(["pmegp_faq.pdf", "fssai_registration_guidance.pdf"]));
    expect(await ensureIngested(embedder, s)).toBeNull();
    expect(await ensureIngested({ name: "other-model", embed: embedder.embed.bind(embedder) }, s)).not.toBeNull();
    expect(listSources("/nonexistent")).toEqual([]);
  });
});

describe("eligibility hard checks run in code and come with the answer", () => {
  const params = paramsFromConfig();
  const rekha = listPersonas().find((p) => p.id === "rekha")!;
  it("Rekha's age check fails before any LLM text", async () => {
    const result = runEngine(rekha.project as ProjectInputRaw, params);
    const r = await answerQuestion("Kya main PMEGP ke liye eligible hoon?", { llm, embedder, store, eligibility: result.full.eligibility, lang: "en" });
    const age = r.eligibility!.find((c) => c.id === "min_age")!;
    expect(age.passed).toBe(false);
    expect(age.messageHi).toContain("18");
  });
  it("config rules carry their source; all are verified except the planning assumption about age for Mudra", () => {
    for (const row of [...configRules("pmegp"), ...configRules("mudra")]) {
      expect(row.source).toBeTruthy();
      expect(row.verified, row.param).toBe(row.param !== "mudra.min_age");
    }
  });
});

describe("checklist and to-do list come from config", () => {
  const params = paramsFromConfig();
  const get = (id: string) => {
    const p = listPersonas().find((x) => x.id === id)!;
    const result = runEngine(p.project as ProjectInputRaw, params);
    return { input: result.input, result };
  };
  it("Sunita (PMEGP, food, OBC): FSSAI, EDP, Udyam, quotations, address proof, category certificate", () => {
    const { input, result } = get("sunita");
    const ids = buildChecklist(input, result).map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(["fssai", "edp_training", "udyam", "quotations", "address_proof", "caste_certificate"]));
    const todo = buildTodo(input, result).map((t) => t.id);
    expect(todo).toEqual(["fssai", "quotations", "pmegp_apply", "edp", "udyam"]);
  });
  it("Lata (Mudra, tailoring, general): no FSSAI, no EDP, no category certificate; bank branch step", () => {
    const { input, result } = get("lata");
    const ids = buildChecklist(input, result).map((c) => c.id);
    expect(ids).not.toContain("fssai");
    expect(ids).not.toContain("edp_training");
    expect(ids).not.toContain("caste_certificate");
    const todo = buildTodo(input, result);
    expect(todo.map((t) => t.id)).toEqual(["udyam", "quotations", "mudra_apply"]);
    const apply = todo.find((t) => t.id === "mudra_apply")!;
    expect(apply.whereHi).toContain("बैंक");
    expect(apply.whereEn.toLowerCase()).toContain("bank");
    expect(apply.carry.map((c) => c.id)).toContain("project_report");
    expect(apply.sayHi.length).toBeGreaterThan(10);
  });
});

describe("schemes API", () => {
  const app = createApp();
  it("ask: auto-ingests, answers with citation or says not found", async () => {
    await clearTestDb();
    const { h } = await signUp(app, { lang: "en" });
    expect((await request(app).post("/api/schemes/ask").send({ question: "Kishor?" })).status).toBe(401);
    const r = await request(app).post("/api/schemes/ask").set(h).send({ question: "Kishor loan kitne tak ka hota hai?" });
    expect(r.status).toBe(200);
    expect(r.body.found).toBe(true);
    expect(r.body.citations[0].sourceUrl).toBe("https://www.mudra.org.in/faq");
    expect(r.body.rules.length).toBeGreaterThan(0);
    expect(r.body.lang).toBe("en");
    expect(/[\u0900-\u097F]/.test(r.body.answer)).toBe(false);
    const none = await request(app).post("/api/schemes/ask").set(h).send({ question: "Cricket ka score?" });
    expect(none.body.found).toBe(false);
    expect((await request(app).post("/api/schemes/ask").set(h).send({ question: "" })).status).toBe(400);
  });
  it("sources lists present and missing files", async () => {
    const { h } = await signUp(app);
    const r = await request(app).get("/api/schemes/sources").set(h);
    const present = r.body.documents.filter((d: { present: boolean }) => d.present).map((d: { id: string }) => d.id);
    expect(present).toEqual(["mudra_faq", "pmegp_guidelines"]);
  });
});

describe.skipIf(!miniLmCached())("multilingual MiniLM embeddings (runs only when the model is cached locally)", () => {
  const mini = new MiniLmEmbedder(false);
  const s = new LocalCosineStore();
  beforeAll(async () => {
    await clearTestDb();
    await ingestFile({ file: "t.pdf", id: "t", title: "Test Scheme", url: "test://", official: false }, pdfPath, mini, s);
  }, 120000);
  it("the same 15 questions retrieve the right section", async () => {
    for (const [q, n] of QUESTIONS) {
      const r = await answerQuestion(q, { llm, embedder: mini, store: s, lang: "en" });
      expect(r.citations[0]?.section, q).toMatch(new RegExp(`^${n}\\.`));
    }
  }, 120000);
  it("Hindi (Devanagari) questions retrieve the matching English section", async () => {
    const cases: Array<[string, number]> = [["किस्त शुरू होने से पहले कितने महीने की छूट मिलती है?", 11], ["महिलाओं के लिए क्या खास सुविधा है?", 15]];
    for (const [q, n] of cases) expect((await answerQuestion(q, { llm, embedder: mini, store: s, lang: "en" })).citations[0]?.section, q).toMatch(new RegExp(`^${n}\\.`));
  });
  it("off-topic questions still get the no-answer text", async () => {
    for (const q of ["क्रिकेट मैच का स्कोर क्या है?", "Biryani ki recipe batao", "Mausam kaisa rahega kal?"])
      expect((await answerQuestion(q, { llm, embedder: mini, store: s, lang: "en" })).found, q).toBe(false);
  });
});
