/** Pages never wait for the LLM: stored or template text at once, better text written in the background. */
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { ProjectFile } from "../../src/db/models.js";
import { projects } from "../../src/db/repositories.js";
import { languageProblems } from "../../src/lib/lang.js";
import { generateChecked } from "../../src/llm/checked.js";
import { getLLM, setLLM } from "../../src/llm/index.js";
import { MockLLM } from "../../src/llm/mock.js";
import type { LLMProvider, StructuredRequest, TextRequest, VisionRequest } from "../../src/llm/types.js";
import { resetSettings } from "../../src/settings.js";
import { signUp } from "../helpers/auth.js";
import { clearTestDb, startTestDb, stopTestDb } from "../helpers/db.js";

const app = createApp();

/** A provider that takes `ms` for every call (30 seconds: the slow, rate-limited service of the bug report). */
class SlowLLM implements LLMProvider {
  readonly name = "slow";
  readonly supportsVision = true;
  calls: string[] = [];
  private inner = new MockLLM();
  constructor(private ms: number) {}
  private wait = () => new Promise<void>((r) => void setTimeout(r, this.ms).unref());
  async text(req: TextRequest) {
    this.calls.push(req.task);
    await this.wait();
    return this.inner.text(req);
  }
  async structured<T>(req: StructuredRequest<T>) {
    this.calls.push(req.task);
    await this.wait();
    return this.inner.structured(req);
  }
  async vision<T>(req: VisionRequest<T>) {
    this.calls.push(req.task);
    await this.wait();
    return this.inner.vision(req);
  }
}

const timed = async <T>(p: PromiseLike<T>) => {
  const t0 = performance.now();
  const value = await p;
  return { value, ms: performance.now() - t0 };
};
const until = async (ok: () => Promise<boolean>) => {
  for (let i = 0; i < 100; i++) {
    if (await ok()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("never became true");
};

beforeAll(startTestDb);
afterAll(stopTestDb);
beforeEach(clearTestDb);
afterEach(() => {
  setLLM(null);
  delete process.env.LLM_TIMEOUT_MS;
  resetSettings();
});

describe("with an LLM that takes 30 seconds", () => {
  it.each(["en", "hi"] as const)("GET /api/project answers in under 500 ms, with a full text in %s", async (lang) => {
    setLLM(new SlowLLM(30_000));
    const { h, fid } = await signUp(app, { persona: "meena", lang });
    const { value: r, ms } = await timed(request(app).get(`/api/project/${fid}`).set({ ...h, "X-Taiyaar-Lang": lang }));
    expect(r.status).toBe(200);
    expect(ms).toBeLessThan(500);
    expect(r.body.explanation.length).toBeGreaterThan(40);
    expect(languageProblems(r.body.explanation, lang, ["Meena"])).toEqual([]);
  });

  it("the spoken summary and the growth figures also answer in under 500 ms", async () => {
    setLLM(new SlowLLM(30_000));
    const { h, fid } = await signUp(app, { persona: "meena", lang: "en" });
    for (const url of [`/api/outputs/${fid}/summary`, `/api/project/${fid}/growth`]) {
      const { value: r, ms } = await timed(request(app).get(url).set({ ...h, "X-Taiyaar-Lang": "en" }));
      expect(r.status).toBe(200);
      expect(ms).toBeLessThan(500);
    }
  });

  it("saving the form answers at once too", async () => {
    setLLM(new SlowLLM(30_000));
    const { h, fid } = await signUp(app, { persona: "meena", lang: "en" });
    const { value: r, ms } = await timed(request(app).put(`/api/business/${fid}`).set(h).send({ values: { name: "Meena" } }));
    expect(r.status).toBe(200);
    expect(ms).toBeLessThan(500);
  });

  it("every call is cut off at the time limit, and a checked text falls back to its template", async () => {
    process.env.LLM_TIMEOUT_MS = "80";
    resetSettings();
    setLLM(new SlowLLM(30_000));
    const llm = await getLLM();
    const req = { task: "verdict.explain", system: "", prompt: "", context: { template: "x" } } as const;
    const { value: err, ms } = await timed(llm.text(req).catch((e: Error) => e));
    expect(String(err)).toMatch(/time limit/);
    expect(ms).toBeLessThan(1000);
    // all attempts together stay inside one time limit
    const out = await timed(generateChecked({ llm, lang: "en", request: req, allowed: [], fallback: () => "the template" }));
    expect(out.value).toMatchObject({ text: "the template", usedFallback: true });
    expect(out.ms).toBeLessThan(200);
  });
});

describe("texts are written once per language and stored with the profile version", () => {
  const get = (fid: string, h: Record<string, string>, lang: string, what = "project") =>
    request(app).get(what === "project" ? `/api/project/${fid}` : `/api/outputs/${fid}/summary`).set({ ...h, "X-Taiyaar-Lang": lang });
  const stored = async (fid: string, lang: "en" | "hi", kind: "verdict" | "summary") => (await projects.require(fid)).texts[lang]?.[kind];

  it("many requests at once cause one LLM call; later requests cause none; a new language causes one more", async () => {
    const llm = new SlowLLM(50);
    setLLM(llm);
    const { h, fid } = await signUp(app, { persona: "meena", lang: "en" });
    await Promise.all(Array.from({ length: 5 }, () => get(fid, h, "en")));
    await until(async () => (await stored(fid, "en", "verdict"))?.source === "llm");
    await get(fid, h, "en");
    await get(fid, h, "en");
    expect(llm.calls.filter((c) => c === "verdict.explain")).toHaveLength(1);
    await get(fid, h, "hi");
    await until(async () => (await stored(fid, "hi", "verdict"))?.source === "llm");
    expect(llm.calls.filter((c) => c === "verdict.explain")).toHaveLength(2);
    await get(fid, h, "en", "summary");
    await until(async () => (await stored(fid, "en", "summary"))?.source === "llm");
    await get(fid, h, "en", "summary");
    expect(llm.calls.filter((c) => c === "summary.audio")).toHaveLength(1);
  });

  it("a changed plan drops the old texts, and a text still being written for the old version is not stored", async () => {
    setLLM(new SlowLLM(150));
    const { h, fid } = await signUp(app, { persona: "sunita", lang: "en" });
    const before = await projects.require(fid);
    await get(fid, h, "en"); // starts writing for the old version
    await request(app).post(`/api/project/${fid}/plan`).set(h).send({ plan: "full" });
    const after = await projects.require(fid);
    expect(after.profileVersion).not.toBe(before.profileVersion);
    await new Promise((r) => setTimeout(r, 300));
    const doc = await ProjectFile.findOne({ founderId: fid }).lean<{ texts: { en?: { verdict?: { text: string } } } }>();
    const full = (await projects.require(fid)).result.full.plan.means.loanP / 100;
    // nothing, or a text about the full plan; never the text about the smaller loan
    if (doc?.texts.en?.verdict) expect(doc.texts.en.verdict.text.replace(/,/g, "")).toContain(String(full));
  });
});
