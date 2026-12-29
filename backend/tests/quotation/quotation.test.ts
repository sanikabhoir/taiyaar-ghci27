import fs from "node:fs";
import path from "node:path";
import * as fc from "fast-check";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { loadPersona } from "../../src/config/data.js";
import type { CapexItem } from "../../src/engine/types.js";
import { getLLM } from "../../src/llm/index.js";
import { extractNumbers } from "../../src/lib/hindiNumbers.js";
import { compareQuotation, comparisonNumbers, matchScore, tokens } from "../../src/quotation/compare.js";
import { QUOTATION_DIR, readQuotation, sha256 } from "../../src/quotation/read.js";
import { renderQuotation } from "../../src/quotation/render.js";
import { SAMPLE_QUOTATIONS, sampleById } from "../../src/quotation/samples.js";
import { manualToExtraction, type QuotationExtraction } from "../../src/quotation/types.js";
import { setLLM } from "../../src/llm/index.js";
import { MockLLM } from "../../src/llm/mock.js";
import { isPureLanguage } from "../../src/lib/lang.js";
import { signUp } from "../helpers/auth.js";
import { startTestDb, stopTestDb } from "../helpers/db.js";

const meenaItems = (loadPersona("meena").project as { capexItems: CapexItem[] }).capexItems;
const q = (id: string) => sampleById(id)!.extraction;
const types = (x: QuotationExtraction) => compareQuotation(meenaItems, x).findings.map((f) => f.type);

describe("matching quotation lines to planned items", () => {
  it("normalises names and aliases", () => {
    expect(tokens("Silai machine (sewing machine), industrial")).toEqual(["silai", "industrial"]);
    expect(tokens("Machine")).toEqual(["machine"]);
    expect(matchScore("Silai machine", "Sewing machine, industrial")).toBe(1);
    expect(matchScore("Embroidery machine", "Computerised embroidery machine")).toBe(1);
    expect(matchScore("Cutting table aur furniture", "Cutting table and furniture")).toBe(1);
    expect(matchScore("Overlock machine", "Silai machine")).toBe(0);
    expect(matchScore("", "x")).toBe(0);
  });
});

describe("quotation comparison (the 3 samples)", () => {
  it("sample 1 matches the plan exactly", () => {
    const c = compareQuotation(meenaItems, q("q1_match"));
    expect(c.status).toBe("ok");
    expect(c.findings).toEqual([]);
    expect(c.matches.every((m) => m.quoteLine !== null)).toBe(true);
    expect(c.planTotalP).toBe(51400000);
  });
  it("sample 2 is missing the embroidery machine", () => {
    const c = compareQuotation(meenaItems, q("q2_missing"));
    expect(c.status).toBe("mismatch");
    const missing = c.findings.find((f) => f.type === "missing_item")!;
    expect(missing.item).toBe("Embroidery machine");
    expect(missing.severity).toBe("risk");
    expect(missing.messageHi).toContain('कोटेशन में "Embroidery machine" नहीं है'); // her item name, quoted as she wrote it
    expect(missing.messageEn).toContain('"Embroidery machine" is not on the quotation');
    expect(types(q("q2_missing"))).toEqual(["missing_item"]); // E20: the missing item is said once, no extra total warning
  });
  it("sample 3: silai price 10% above plan, and the printed total is wrong", () => {
    const c = compareQuotation(meenaItems, q("q3_price"));
    const price = c.findings.find((f) => f.type === "price_diff")!;
    expect(price.item).toBe("Silai machine");
    expect(price.diffPct).toBe(10);
    expect(price.messageHi).toContain("₹1,80,000");
    expect(price.messageHi).toContain("₹1,98,000");
    expect(price.messageHi).toContain("10% ज़्यादा");
    const total = c.findings.find((f) => f.type === "total_mismatch")!;
    expect(total.messageHi).toContain("₹5,32,000");
    expect(total.messageHi).toContain("₹5,40,000");
    expect(c.findings[0].severity).toBe("risk"); // risks are listed first
  });
});

describe("other checks", () => {
  const base = q("q1_match");
  it("difference within 5% is not flagged; above 5% is", () => {
    const within = { ...base, lines: base.lines.map((l, i) => (i === 1 ? { ...l, unitPrice: 22900, amount: 45800 } : l)), printedTotal: 515800 };
    expect(types(within)).toEqual([]);
    const over = { ...base, lines: base.lines.map((l, i) => (i === 1 ? { ...l, unitPrice: 23200, amount: 46400 } : l)), printedTotal: 516400 };
    expect(types(over)).toEqual(["price_diff"]);
  });
  it("lower prices are reported as 'कम'", () => {
    const cheaper = { ...base, lines: base.lines.map((l, i) => (i === 3 ? { ...l, unitPrice: 200000, amount: 200000 } : l)), printedTotal: 464000 };
    const c = compareQuotation(meenaItems, cheaper);
    expect(c.findings.find((f) => f.type === "price_diff")!.messageHi).toContain("20% कम");
  });
  it("line maths, extra items, missing vendor details, no printed total", () => {
    const x: QuotationExtraction = {
      ...base,
      vendorName: null,
      printedTotal: null,
      lines: [...base.lines.map((l, i) => (i === 1 ? { ...l, amount: 54000 } : l)), { name: "Steam press", quantity: 1, unitPrice: 6000, amount: 6000 }],
    };
    const c = compareQuotation(meenaItems, x);
    expect(c.findings.map((f) => f.type).sort()).toEqual(["extra_item", "line_math", "price_diff", "vendor_missing"].sort()); // total 5,30,000 vs 5,14,000 is within 5%
    expect(c.findings.find((f) => f.type === "line_math")!.messageHi).toContain("₹44,000 होना चाहिए");
    expect(c.findings.find((f) => f.type === "extra_item")!.severity).toBe("info");
  });
  it("an only-info result is still ok", () => {
    const x = { ...base, lines: [...base.lines, { name: "Thread box", quantity: null, unitPrice: null, amount: 100 }], printedTotal: 514100 };
    expect(compareQuotation(meenaItems, x).status).toBe("ok");
  });
  it("unreadable photos ask for a better photo, never guess", () => {
    const c = compareQuotation(meenaItems, { readable: false, vendorName: null, date: null, lines: [], printedTotal: 5 });
    expect(c.status).toBe("unreadable");
    expect(c.findings[0].messageHi).toContain("फ़ोटो");
    expect(isPureLanguage(c.findings[0].messageHi, "hi")).toBe(true);
    expect(c.printedTotalP).toBe(500);
    expect(compareQuotation(meenaItems, { ...base, lines: [] }).status).toBe("unreadable");
  });
  it("every number in the Hindi messages comes from the plan or the quotation", () => {
    for (const s of SAMPLE_QUOTATIONS) {
      const c = compareQuotation(meenaItems, s.extraction);
      const allowed = new Set([...comparisonNumbers(c), ...s.extraction.lines.flatMap((l) => [l.quantity ?? 0, l.unitPrice ?? 0, l.amount])]);
      for (const f of c.findings) for (const n of extractNumbers(f.messageHi)) expect(allowed.has(n.value), `${n.value} in ${f.messageHi}`).toBe(true);
    }
  });
  it("Hindi item labels from the registration are used in Hindi messages", () => {
    const plan: CapexItem[] = [{ name: "Sewing machines", labelHi: "सिलाई मशीनें", amount: 180000, kind: "machine" }];
    const c = compareQuotation(plan, { readable: true, vendorName: "V", date: "d", lines: [], printedTotal: null });
    expect(c.status).toBe("unreadable");
    const c2 = compareQuotation(plan, { readable: true, vendorName: "V", date: "d", lines: [{ name: "Other thing", quantity: 1, unitPrice: 5, amount: 5 }], printedTotal: 5 });
    const miss = c2.findings.find((f) => f.type === "missing_item")!;
    expect(miss.messageHi).toContain("सिलाई मशीनें");
    expect(isPureLanguage(miss.messageHi, "hi")).toBe(true);
  });
  it("typed amounts become the same comparison as a photo", () => {
    const x = manualToExtraction({ vendorName: "V", date: "1 Dec", printedTotal: null, items: meenaItems.map((i) => ({ name: i.name, amount: i.name.startsWith("Embroidery") ? null : i.amount })) });
    expect(x.lines).toHaveLength(3);
    expect(types(x)).toContain("missing_item");
    expect(manualToExtraction({ vendorName: null, date: null, printedTotal: null, items: [{ name: "a", amount: null }] }).readable).toBe(false);
  });
  it("property: a quotation that copies the plan is always ok", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 900000 }), { minLength: 1, maxLength: 4 }), (amounts) => {
        const names = ["Silai machine", "Overlock machine", "Steam press", "Embroidery machine"];
        const plan: CapexItem[] = amounts.map((a, i) => ({ name: names[i], amount: a, kind: "machine" }));
        const lines = plan.map((p) => ({ name: p.name, quantity: 1, unitPrice: p.amount, amount: p.amount }));
        const total = amounts.reduce((a, b) => a + b, 0);
        return compareQuotation(plan, { readable: true, vendorName: "V", date: "d", lines, printedTotal: total }).status === "ok";
      }),
    );
  });
});

describe("sample images and mock vision", () => {
  it("the committed images are the rendered samples, and the mock reads them by hash", async () => {
    const llm = await getLLM();
    for (const s of SAMPLE_QUOTATIONS) {
      const png = fs.readFileSync(path.join(QUOTATION_DIR(), `${s.id}.png`));
      expect(sha256(renderQuotation(s))).toBe(sha256(png));
      expect(await readQuotation(llm, png, "image/png")).toEqual(s.extraction);
    }
  });
  it("an unknown photo is unreadable in mock mode", async () => {
    const r = await readQuotation(await getLLM(), Buffer.from("not an image"), "image/jpeg");
    expect(r.readable).toBe(false);
  });
  it("sample vendors are visibly fictional", () => {
    for (const s of SAMPLE_QUOTATIONS) expect(s.extraction.vendorName).toMatch(/Namoona|Udaharan|Kalpit/);
  });
});

describe("quotation API", () => {
  const app = createApp();
  let fid: string;
  let h: Record<string, string>;
  beforeAll(async () => {
    await startTestDb();
    ({ fid, h } = await signUp(app, { persona: "meena" }));
  });
  afterAll(async () => {
    setLLM(null);
    await stopTestDb();
  });

  it("lists samples labelled simulated and serves their images (no login needed)", async () => {
    const r = await request(app).get("/api/quotation/samples");
    expect(r.body.simulated).toBe(true);
    expect(r.body.samples).toHaveLength(3);
    const img = await request(app).get(r.body.samples[0].imageUrl);
    expect(img.status).toBe(200);
    expect(img.headers["content-type"]).toContain("image/png");
    expect((await request(app).get("/api/quotation/samples/nope.png")).status).toBe(404);
  });
  it("checks a sample against her project file and stores only the result", async () => {
    expect((await request(app).post(`/api/quotation/${fid}/sample/q2_missing`)).status).toBe(401);
    const r = await request(app).post(`/api/quotation/${fid}/sample/q2_missing`).set(h);
    expect(r.status).toBe(200);
    expect(r.body.simulated).toBe(true);
    expect(r.body.comparison.status).toBe("mismatch");
    const latest = await request(app).get(`/api/quotation/${fid}`).set(h);
    expect(latest.body.latest.comparison.findings[0].type).toBe("missing_item");
    expect(JSON.stringify(latest.body)).not.toContain("base64");
  });
  it("accepts an uploaded photo; rejects non-images and missing files", async () => {
    const png = fs.readFileSync(path.join(QUOTATION_DIR(), "q1_match.png"));
    const ok = await request(app).post(`/api/quotation/${fid}`).set(h).attach("photo", png, { filename: "q.png", contentType: "image/png" });
    expect(ok.body.comparison.status).toBe("ok");
    expect(ok.body.simulated).toBe(false);
    const bad = await request(app).post(`/api/quotation/${fid}`).set(h).attach("photo", Buffer.from("x"), { filename: "a.txt", contentType: "text/plain" });
    expect(bad.status).toBe(415);
    expect((await request(app).post(`/api/quotation/${fid}`).set(h)).status).toBe(400);
  });
  it("typed amounts are checked the same way and stored as manual", async () => {
    const items = meenaItems.map((i) => ({ name: i.name, amount: i.name.startsWith("Silai") ? 198000 : i.amount }));
    const r = await request(app).post(`/api/quotation/${fid}/manual`).set(h).send({ vendorName: "Sharma Machines", date: "2026-12-01", items, printedTotal: null });
    expect(r.status).toBe(200);
    expect(r.body.manual).toBe(true);
    expect(r.body.comparison.findings.map((f: { type: string }) => f.type)).toContain("price_diff");
    expect((await request(app).post(`/api/quotation/${fid}/manual`).set(h).send({ items: [] })).status).toBe(400);
  });
  it("without a vision model: photos are refused with a clear code, samples and typing still work", async () => {
    class NoVision extends MockLLM {
      override readonly supportsVision: boolean = false;
    }
    setLLM(new NoVision());
    const png = fs.readFileSync(path.join(QUOTATION_DIR(), "q1_match.png"));
    const photo = await request(app).post(`/api/quotation/${fid}`).set(h).attach("photo", png, { filename: "q.png", contentType: "image/png" });
    expect(photo.status).toBe(501);
    expect(photo.body.error).toBe("photo_not_supported");
    const sample = await request(app).post(`/api/quotation/${fid}/sample/q3_price`).set(h);
    expect(sample.body.comparison.findings.map((f: { type: string }) => f.type)).toContain("total_mismatch");
    expect((await request(app).get("/api/config")).body.quotationPhotoEnabled).toBe(false);
    setLLM(null);
  });
  it("needs a project file first", async () => {
    const fresh = await signUp(app);
    const r = await request(app).post(`/api/quotation/${fresh.fid}/sample/q1_match`).set(fresh.h);
    expect(r.status).toBe(404);
  });
});
