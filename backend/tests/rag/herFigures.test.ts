/**
 * D16: "How much subsidy will I get and when will it come?" got only "35% of the project cost".
 * D17: a settings answer was labelled as if it came from a document ("Section: PMEGP Guidelines, ...").
 */
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { HashEmbedder } from "../../src/rag/embed.js";
import { LocalCosineStore } from "../../src/rag/store.js";
import { type AskContext, answerQuestion } from "../../src/rag/answer.js";
import { getLLM } from "../../src/llm/index.js";
import { isPureLanguage } from "../../src/lib/lang.js";
import { signUp } from "../helpers/auth.js";
import { startTestDb, stopTestDb } from "../helpers/db.js";
import { saveSampleFile } from "../../src/services/projectFile.js";

const ctx: AskContext = {
  profile: { businessType: "tailoring", area: "rural", gender: "female", socialCategory: "general", sector: "manufacturing" },
  recommended: "pmegp",
  eligible: ["pmegp"],
  mudraCategory: null,
  history: [],
  // her engine figures ("Meena Test", project cost ₹1,13,300)
  figures: { projectCost: 113300, ownContribution: 5665, subsidy: 39655, loan: 107635, effectiveLoan: 67980, lockInYears: 3, emi: 2533 },
};
beforeAll(startTestDb);
afterAll(stopTestDb);
const deps = async (lang: "hi" | "en") => ({ llm: await getLLM(), embedder: new HashEmbedder(), store: new LocalCosineStore(), lang, context: ctx });

describe("D16: answers use her own figures and answer every part", () => {
  it("subsidy amount in ₹ AND when it comes (held 3 years, then adjusted against the loan)", async () => {
    const r = await answerQuestion("How much subsidy will I get and when will it come?", await deps("en"));
    expect(r.source).toBe("settings");
    expect(r.answer).toContain("35%");
    expect(r.answer).toContain("₹39,655");
    expect(r.answer).toMatch(/3 years/);
    expect(r.answer).toMatch(/adjusted against (your|the) loan/);
    expect(r.answer).toContain("₹67,980");
    expect(r.answer).toContain("₹1,07,635");
  });
  it("in Hindi too, in plain Hindi", async () => {
    const r = await answerQuestion("मुझे कितनी सब्सिडी मिलेगी और कब मिलेगी?", await deps("hi"));
    expect(r.answer).toContain("₹39,655");
    expect(r.answer).toMatch(/3 साल/);
    expect(isPureLanguage(r.answer, "hi")).toBe(true);
  });
  it("own share and loan questions get her rupee amounts", async () => {
    const own = await answerQuestion("How much money do I have to put in myself?", await deps("en"));
    expect(own.answer).toContain("₹5,665");
    const loan = await answerQuestion("How much loan will the bank give me?", await deps("en"));
    expect(loan.answer).toContain("₹1,07,635");
  });
});

describe("D17: a settings answer says where it really comes from", () => {
  it("source: 'Taiyaar scheme settings (not yet checked against the official document)', no document section", async () => {
    const r = await answerQuestion("How much subsidy will I get?", await deps("en"));
    expect(r.citations).toHaveLength(1);
    const c = r.citations[0];
    expect(c.official).toBe(false);
    expect(c.docTitle).toBe("Source: Taiyaar scheme settings (not yet checked against the official document)");
    expect(c.sections).toEqual([]);
    expect(c.section).toBeNull();
    expect(JSON.stringify(r.citations)).not.toMatch(/Guidelines, section/);
  });
});

describe("the API passes her engine figures", () => {
  it("asked from her page, the subsidy answer has her ₹ amount", async () => {
    const app = createApp();
    const { h, fid } = await signUp(app, { lang: "en" });
    const { result } = await saveSampleFile(fid, "sunita");
    const res = await request(app).post("/api/schemes/ask").set(h).send({ question: "How much subsidy will I get and when?", founderId: fid });
    expect(res.status).toBe(200);
    const sub = Math.round(result.full.plan.means.subsidyP / 100).toLocaleString("en-IN");
    expect(res.body.answer).toContain(`₹${sub}`);
  });
});
