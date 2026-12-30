/** The official PMEGP guideline: every value marked `checked` is really in the stored text, and answers use it. */
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getConfig } from "../../src/config/schemes.js";
import { SchemeChunk } from "../../src/db/models.js";
import { isPureLanguage } from "../../src/lib/lang.js";
import { getLLM } from "../../src/llm/index.js";
import type { LLMProvider } from "../../src/llm/types.js";
import { type AskContext, answerQuestion } from "../../src/rag/answer.js";
import { HashEmbedder, normalizeForMatch } from "../../src/rag/embed.js";
import { textPages } from "../../src/rag/extract.js";
import { ensureIngested } from "../../src/rag/ingest.js";
import { LocalCosineStore } from "../../src/rag/store.js";
import { getSettings } from "../../src/settings.js";
import { startTestDb, stopTestDb } from "../helpers/db.js";

const embedder = new HashEmbedder();
const store = new LocalCosineStore();
// the demo founder: a snack business in a city, project cost ₹1,36,000
const ctx: AskContext = {
  profile: { businessType: "snacks", area: "urban", gender: "female", socialCategory: "general", sector: "manufacturing" },
  recommended: "pmegp",
  eligible: ["pmegp"],
  mudraCategory: null,
  history: [],
  figures: { projectCost: 136000, ownContribution: 6800, subsidy: 34000, loan: 129200, effectiveLoan: 95200, lockInYears: 3, emi: 3044 },
};
const ask = async (q: string, lang: "hi" | "en" = "en", llm?: LLMProvider) => answerQuestion(q, { llm: llm ?? (await getLLM()), embedder, store, lang, context: ctx });

beforeAll(async () => {
  await startTestDb();
  await ensureIngested(embedder, store);
});
afterAll(stopTestDb);

describe("values compared with the official document", () => {
  const pages = textPages(fs.readFileSync(path.join(getSettings().dataDir, "schemes", "pmegp_guidelines.txt"), "utf8"));
  const checked = getConfig().leaves().filter(([, l]) => l.checked);
  it("the words given for each value are on the given page", () => {
    expect(pages).toHaveLength(29);
    expect(checked.length).toBeGreaterThan(15);
    const faq = fs.readFileSync(path.join(getSettings().dataDir, "schemes", "mudra_faq.html"), "utf8").replace(/<[^>]+>/g, " ");
    for (const [p, l] of checked) {
      const page = normalizeForMatch(p.startsWith("mudra.") ? faq : pages.find((x) => x.page === l.checked!.page)!.text);
      expect(page.includes(normalizeForMatch(l.checked!.quote)), p).toBe(true);
    }
  });
  it("the subsidy table on page 4 has the same rates as the settings", () => {
    const page = pages[3].text;
    const pct = (p: string) => `${String(getConfig().v<number>(p) * 100)}%`;
    const row = (name: string) => page.split("\n").find((l) => l.startsWith(name))!;
    for (const [name, g] of [["General Category", "general"], ["Special Category", "special"]]) {
      expect(row(name)).toContain(`Urban ${pct(`pmegp.margin_money_rate.${g}.urban`)}`);
      expect(row(name)).toContain(`Rural ${pct(`pmegp.margin_money_rate.${g}.rural`)}`);
    }
  });
});

describe("answers about PMEGP", () => {
  it("her own amount first, with the page of the official document", async () => {
    const r = await ask("How much subsidy will I get and when?");
    expect(r.source).toBe("checked");
    expect(r.answer).toContain("₹34,000");
    expect(r.answer).toMatch(/3 years/);
    expect(r.answer).not.toMatch(/not yet verified/);
    expect(r.citations).toHaveLength(1);
    expect(r.citations[0]).toMatchObject({ docId: "pmegp_guidelines", official: true, pages: [4, 14] });
    expect(r.citations[0].sourceUrl).toMatch(/^https:\/\/pmegp\.msme\.gov\.in\//);
  });
  it("in Hindi, with no English mixed in", async () => {
    const r = await ask("मुझे कितनी सब्सिडी मिलेगी?", "hi");
    expect(r.answer).toContain("₹34,000");
    expect(isPureLanguage(r.answer, "hi")).toBe(true);
  });
  it("training: not compulsory for her small project, but she is told to ask", async () => {
    const r = await ask("Is EDP training compulsory for me?");
    expect(r.answer).toMatch(/not compulsory for projects up to ₹2,00,000/);
    expect(r.answer).toMatch(/check with the DIC/);
  });
  it("other questions are quoted from the document", async () => {
    const r = await ask("Is a caste certificate a document for the application?");
    expect(r.source).toBe("guideline");
    expect(r.answer).toMatch(/Certificate/i);
    expect(r.citations[0].official).toBe(true);
  });
  it.each([
    ["Can my husband also apply?", "क्या मेरे पति भी आवेदन कर सकते हैं?", 7, /only one person/i],
    ["Do I have to pledge my gold as security?", "क्या कुछ गिरवी रखना होगा?", 13, /₹10,00,000/],
    ["How many years to repay the loan?", "लोन कितने साल में चुकाना है?", 10, /3 to 7 years/],
    ["Can I buy land with it?", "क्या ज़मीन ख़रीद सकती हूँ?", 6, /land cannot/],
    ["When can I apply?", "आवेदन कब कर सकती हूँ?", 10, /online.*official PMEGP portal or your nearest DIC\/KVIC office; check the latest status there/],
    ["Do I need Aadhaar?", "क्या आधार चाहिए?", 11, /never here/],
    ["How long does it take to get the loan?", "लोन मिलने में कितना समय लगेगा?", 13, /decide within 30 days/],
    ["What if my application is rejected?", "आवेदन रद्द हो गया तो?", 13, /told the reason/],
    ["Will the loan be waived if I stop paying?", "क्या लोन माफ़ हो जाएगा?", 14, /must be repaid/],
    ["Is there interest on the full loan?", "ब्याज कितना लगेगा?", 14, /No interest is charged on the part/],
  ])("%s: the checked rule, in both languages, with its page", async (en, hi, page, says) => {
    const a = await ask(en);
    expect(a.source).toBe("checked");
    expect(a.answer).toMatch(says);
    expect(a.citations[0].pages).toContain(page);
    const b = await ask(hi, "hi");
    expect(b.source).toBe("checked");
    expect(b.citations[0].pages).toContain(page);
    expect(isPureLanguage(b.answer, "hi"), b.answer).toBe(true);
  });
  it("words inside other words do not pick a rule", async () => {
    expect((await ask("Which occupation is allowed?")).answer).not.toMatch(/only one person from a family/i);
  });
  it("questions about something else are not answered from the scheme", async () => {
    for (const q of ["Cricket ka score?", "Who won the election?", "Tell me a joke", "What is the price of gold today?"]) expect((await ask(q)).found, q).toBe(false);
  });
  it("a Hindi question about something only the English document covers is found with English search words", async () => {
    const mock = await getLLM();
    const llm = Object.assign(Object.create(mock) as LLMProvider, {
      structured: async () => ({ onTopic: true, rules: [], words: "one person one family eligible" }),
    });
    const r = await ask("क्या देवर के साथ मिलकर कर सकती हूँ?", "hi", llm);
    expect(r.found).toBe(true);
    expect(r.crossLanguage).toBe(true);
    expect(r.citations[0].page).toBe(7); // the page the rule is on, not where its section starts
  });
});

describe("what the AI may and may not do", () => {
  const withRoute = async (route: { onTopic: boolean; rules: string[]; words: string }) => {
    const mock = await getLLM();
    return Object.assign(Object.create(mock) as LLMProvider, { structured: async () => route, text: async () => "The subsidy is 25% and the loan is not given as cash." });
  };
  it("it picks the rule; the rule's own words are shown", async () => {
    const r = await ask("Would they take my jewellery?", "en", await withRoute({ onTopic: true, rules: ["collateral"], words: "jewellery" }));
    expect(r.source).toBe("checked");
    expect(r.answer).toMatch(/should not ask you to pledge/);
  });
  it("a rule it invents is ignored", async () => {
    const r = await ask("Would they take my jewellery?", "en", await withRoute({ onTopic: true, rules: ["free_money"], words: "" }));
    expect(r.source).not.toBe("checked");
  });
  it("it cannot rephrase a checked rule", async () => {
    expect((await ask("How long does it take to get the loan?", "en", await withRoute({ onTopic: true, rules: [], words: "" }))).answer).not.toMatch(/not given as cash/);
  });
  it("Mudra limits come from the official Mudra page", async () => {
    const r = await ask("मुद्रा में कितना लोन मिलता है?", "hi");
    expect(r.source).toBe("checked");
    expect(r.answer).toMatch(/₹50,000.*₹5,00,000.*₹10,00,000/);
    expect(r.answer).not.toContain("1,29,200"); // her PMEGP loan is not a Mudra figure
    expect(r.citations[0].docId).toBe("mudra_faq");
  });
  it("her own document list is the answer to 'which papers?'", async () => {
    const r = await answerQuestion("मुझे कौन से काग़ज़ चाहिए?", { llm: await getLLM(), embedder, store, lang: "hi", context: { ...ctx, papers: { hi: ["फ़ोटो", "आधार कार्ड"], en: ["Photo", "Aadhaar card"] } } });
    expect(r.answer).toContain("फ़ोटो; आधार कार्ड");
  });
});

describe("the store follows the files", () => {
  it("a document missing from an existing database is added, and nothing is loaded twice", async () => {
    await SchemeChunk.deleteMany({ docId: "pmegp_guidelines" });
    const fresh = new LocalCosineStore();
    const [a, b] = await Promise.all([ensureIngested(embedder, fresh), ensureIngested(embedder, fresh)]);
    expect(a?.ingested.map((d) => d.id)).toEqual(["pmegp_guidelines"]);
    expect(b).toBe(a);
    expect(await ensureIngested(embedder, fresh)).toBeNull();
  });
  it("chunks from an older version of the file are replaced", async () => {
    await SchemeChunk.updateMany({ docId: "mudra_faq" }, { $unset: { contentHash: 1 } });
    const before = await SchemeChunk.countDocuments();
    expect((await ensureIngested(embedder, new LocalCosineStore()))?.ingested.map((d) => d.id)).toEqual(["mudra_faq"]);
    expect(await SchemeChunk.countDocuments()).toBe(before);
  });
});
