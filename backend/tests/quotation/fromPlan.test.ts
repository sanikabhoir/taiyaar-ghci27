/** E18–E21: samples come from HER plan; only what is actually missing is flagged; several quotations combine. */
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { loadPersona } from "../../src/config/data.js";
import type { CapexItem } from "../../src/engine/types.js";
import { getLLM } from "../../src/llm/index.js";
import { combineQuotations, compareQuotation } from "../../src/quotation/compare.js";
import { readQuotation } from "../../src/quotation/read.js";
import { renderQuotation } from "../../src/quotation/render.js";
import { samplesFor } from "../../src/quotation/samples.js";
import type { QuotationExtraction } from "../../src/quotation/types.js";
import { signUp } from "../helpers/auth.js";
import { startTestDb, stopTestDb } from "../helpers/db.js";

const items = (p: string) => (loadPersona(p).project as { capexItems: CapexItem[] }).capexItems;
const types = (plan: CapexItem[], x: QuotationExtraction) => compareQuotation(plan, x).findings.map((f) => f.type);

describe("E18: sample quotations are generated from her plan", () => {
  for (const persona of ["lata", "sunita", "meena"]) {
    it(`${persona}: one matching, one slightly higher, one with a missing item`, () => {
      const plan = items(persona);
      const s = samplesFor(plan);
      expect(s.map((x) => x.id)).toEqual(["match", "higher", "missing"]);
      expect(compareQuotation(plan, s[0].extraction).status).toBe("ok");
      const hi = compareQuotation(plan, s[1].extraction);
      expect(hi.findings.map((f) => f.type)).toEqual(["price_diff"]);
      expect(hi.findings[0].diffPct!).toBeGreaterThan(5);
      expect(hi.findings[0].diffPct!).toBeLessThanOrEqual(15);
      expect(types(plan, s[2].extraction)).toEqual(["missing_item"]); // and nothing else
      for (const x of s) expect(x.extraction.vendorName).toMatch(/Namoona|Udaharan|Kalpit/);
    });
  }
  it("the mock vision reads a generated sample image back to the same contents", async () => {
    const s = samplesFor(items("lata"))[1];
    expect(await readQuotation(await getLLM(), renderQuotation(s), "image/png")).toEqual(s.extraction);
  });
});

describe("E20: warn only about what is actually missing", () => {
  const plan = items("meena");
  const full = samplesFor(plan)[0].extraction;
  it("only the date missing: asks for the date, not the shop name", () => {
    const f = compareQuotation(plan, { ...full, date: null }).findings;
    expect(f.map((x) => x.type)).toEqual(["vendor_missing"]);
    expect(f[0].messageEn).toMatch(/date/);
    expect(f[0].messageEn).not.toMatch(/name|address/);
    expect(f[0].messageHi).toContain("तारीख़");
    expect(f[0].messageHi).not.toContain("नाम");
  });
  it("only the shop name missing: asks for the name, not the date", () => {
    const f = compareQuotation(plan, { ...full, vendorName: null }).findings;
    expect(f[0].messageEn).toMatch(/shop's name/);
    expect(f[0].messageEn).not.toMatch(/date/);
  });
  it("a missing item is not reported twice (no extra 'total differs' warning)", () => {
    const x = { ...full, lines: full.lines.slice(1), printedTotal: null };
    expect(types(plan, x)).toEqual(["missing_item"]);
  });
});

describe("E21: several quotations combine; only items missing from all are flagged", () => {
  const plan = items("meena");
  const full = samplesFor(plan)[0].extraction;
  const without = (i: number, vendor: string): QuotationExtraction => ({ ...full, vendorName: vendor, lines: full.lines.filter((_, j) => j !== i), printedTotal: null });
  it("two quotations each missing a different item cover everything", () => {
    const c = combineQuotations(plan, [
      { id: "a", extraction: without(0, "Shop A") },
      { id: "b", extraction: without(1, "Shop B") },
    ]);
    expect(c.findings.filter((f) => f.type === "missing_item")).toEqual([]);
    expect(c.status).toBe("ok");
    expect(c.matches).toHaveLength(plan.length);
    expect(c.matches[0]).toMatchObject({ planItem: plan[0].name, quoteP: plan[0].amount * 100, source: "Shop B" });
    expect(c.matches[1].source).toBe("Shop A");
  });
  it("an item missing from all quotations is flagged once", () => {
    const c = combineQuotations(plan, [
      { id: "a", extraction: without(2, "Shop A") },
      { id: "b", extraction: without(2, "Shop B") },
    ]);
    const miss = c.findings.filter((f) => f.type === "missing_item");
    expect(miss).toHaveLength(1);
    expect(miss[0].item).toBe(plan[2].name);
    expect(miss[0].messageEn).toMatch(/none of your quotations/i);
  });
});

describe("quotation API: her samples, empty items, several quotations", () => {
  const app = createApp();
  let fid: string;
  let h: Record<string, string>;
  beforeAll(async () => {
    await startTestDb();
    ({ fid, h } = await signUp(app, { persona: "lata" }));
  });
  afterAll(stopTestDb);

  it("lists 3 samples made from her plan, each with its picture", async () => {
    const r = await request(app).get(`/api/quotation/${fid}/samples`).set(h);
    expect(r.status).toBe(200);
    expect(r.body.simulated).toBe(true);
    expect(r.body.samples.map((s: { id: string }) => s.id)).toEqual(["match", "higher", "missing"]);
    expect(r.body.samples[0].image).toMatch(/^data:image\/png;base64,/);
    const ok = await request(app).post(`/api/quotation/${fid}/sample/match`).set(h);
    expect(ok.body.latest.comparison.status).toBe("ok");
  });
  it("typed quotation with some items left empty is fine; all empty asks for at least one amount", async () => {
    await request(app).delete(`/api/quotation/${fid}`).set(h);
    const plan = items("lata");
    const none = await request(app).post(`/api/quotation/${fid}/manual`).set(h).send({ items: plan.map((i) => ({ name: i.name, amount: null })) });
    expect(none.status).toBe(400);
    expect(none.body.error).toBe("no_amounts");
    const a = await request(app)
      .post(`/api/quotation/${fid}/manual`)
      .set(h)
      .send({ vendorName: "Shop A", date: "2026-12-10", items: plan.map((i, j) => ({ name: i.name, amount: j === 0 ? null : i.amount })) });
    expect(a.status).toBe(200);
    expect(a.body.combined.findings.map((f: { type: string }) => f.type)).toEqual(["missing_item"]);
    const b = await request(app)
      .post(`/api/quotation/${fid}/manual`)
      .set(h)
      .send({ vendorName: "Shop B", date: "2026-12-11", items: plan.map((i, j) => ({ name: i.name, amount: j === 0 ? i.amount : null })) });
    expect(b.body.quotations).toHaveLength(2);
    expect(b.body.combined.status).toBe("ok");
    const all = await request(app).get(`/api/quotation/${fid}`).set(h);
    expect(all.body.quotations).toHaveLength(2);
    const del = await request(app).delete(`/api/quotation/${fid}/${all.body.quotations[1].id}`).set(h);
    expect(del.body.quotations).toHaveLength(1);
    expect(del.body.combined.findings.map((f: { type: string }) => f.type)).toEqual(["missing_item"]);
  });
});

describe("E22: a busy photo reader", () => {
  const app = createApp();
  let fid: string;
  let h: Record<string, string>;
  beforeAll(async () => {
    await startTestDb();
    ({ fid, h } = await signUp(app, { persona: "lata" }));
  });
  afterAll(async () => {
    const { setLLM } = await import("../../src/llm/index.js");
    setLLM(null);
    await stopTestDb();
  });
  it("a real photo gets a clear 'try again or type' answer; a sample shows what its picture says", async () => {
    const { setLLM } = await import("../../src/llm/index.js");
    const { MockLLM } = await import("../../src/llm/mock.js");
    class Busy extends MockLLM {
      override async vision<T>(): Promise<T> {
        throw new Error("groq HTTP 429: Rate limit reached");
      }
    }
    setLLM(new Busy());
    const photo = await request(app).post(`/api/quotation/${fid}`).set(h).attach("photo", Buffer.from("\x89PNG\r\n\x1a\n0", "latin1"), { filename: "q.png", contentType: "image/png" });
    expect(photo.status).toBe(503);
    expect(photo.body.error).toBe("photo_busy");
    const sample = await request(app).post(`/api/quotation/${fid}/sample/higher`).set(h);
    expect(sample.status).toBe(200);
    expect(sample.body.latest.comparison.findings.map((f: { type: string }) => f.type)).toEqual(["price_diff"]);
  });
});
