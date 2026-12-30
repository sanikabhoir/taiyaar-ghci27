import * as fc from "fast-check";
import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../../src/app.js";
import { loadBenchmark, loadPersona } from "../../src/config/data.js";
import { checkinParamsFromConfig, paramsFromConfig } from "../../src/config/engineParams.js";
import type { ProjectFileDoc } from "../../src/db/repositories.js";
import { evaluateWeek, type WeekInput, weeklyPlanUnits } from "../../src/engine/checkin.js";
import { BUSINESS_TYPES, ProjectInputSchema, type Plan } from "../../src/engine/types.js";
import { evaluateProject } from "../../src/engine/verdict.js";
import { isPureLanguage } from "../../src/lib/lang.js";
import { getLLM } from "../../src/llm/index.js";
import { overrideMock } from "../../src/llm/mock.js";
import { evaluateAndDescribe, loadDemoSeries, loadFixes, pickAdvice, simulatedWeek } from "../../src/checkins/service.js";
import { chosenEvaluation } from "../../src/outputs/facts.js";
import { signUp } from "../helpers/auth.js";
import { startTestDb, stopTestDb } from "../helpers/db.js";
import { resetSettings } from "../../src/settings.js";

const params = checkinParamsFromConfig();
function fileFor(id: string): ProjectFileDoc {
  const input = ProjectInputSchema.parse(loadPersona(id).project);
  const result = evaluateProject(input, paramsFromConfig(), loadBenchmark(input.businessType));
  return { founderId: "t", input, result, profile: { name: id, education: "", location: "", existingLoans: false }, verdict: result.verdict, texts: {}, profileVersion: "t", plan: result.suggested ? "suggested" : "full" };
}
const meena = fileFor("meena");
/** (the slow first months have their own tests: engine/retestMoney.test.ts) */
const plan: Plan = { ...chosenEvaluation(meena).plan, rampUp: [] };
const weeks = (units: number[]): WeekInput[] => units.map((u, i) => ({ week: i + 1, unitsSold: u, daysWorked: 6, problem: "none" }));

describe("check-in engine", () => {
  it("expected weekly units come from the plan", () => {
    expect(weeklyPlanUnits(plan, 6, 1)).toBe(14 * 6);
  });
  it("on plan is on track; projected profit comes from the weekly average", () => {
    const e = weeklyPlanUnits(plan, 6, 1);
    const r = evaluateWeek(plan, weeks([e, e, e]), 3, params);
    expect(r.status).toBe("on_track");
    expect(r.rollingRatio).toBe(1);
    expect(Math.abs(r.projectedMonthlyProfitP - plan.operatingProfitMonthlyP)).toBeLessThanOrEqual(1);
    expect(r.flags).toEqual([]);
  });
  it("uses the rolling window and the thresholds from config", () => {
    const e = weeklyPlanUnits(plan, 6, 1);
    expect(evaluateWeek(plan, weeks([e, e * 0.8]), 2, params).status).toBe("on_track"); // avg 0.9
    expect(evaluateWeek(plan, weeks([e * 0.8, e * 0.8, e * 0.8]), 3, params)).toMatchObject({ status: "watch", flags: ["sales_low"] });
    expect(evaluateWeek(plan, weeks([e * 0.5, e * 0.5, e * 0.5]), 3, params).status).toBe("at_risk");
    expect(evaluateWeek(plan, weeks([0, 0, 0, e, e, e]), 6, params).status).toBe("on_track"); // only last 3 weeks count
  });
  it("low EMI cover alone can trigger watch / at risk", () => {
    const e = weeklyPlanUnits(plan, 6, 1);
    const surplus = evaluateWeek({ ...plan, emiP: 0 }, weeks([e]), 1, params).projectedMonthlyProfitP;
    const tight: Plan = { ...plan, emiP: surplus }; // coverage exactly 1.0 at plan
    expect(evaluateWeek(tight, weeks([e]), 1, params)).toMatchObject({ status: "watch", flags: ["emi_cover_low"] });
    expect(evaluateWeek(tight, weeks([e * 0.95]), 1, params).status).toBe("at_risk");
  });
  it("no EMI means no coverage figure; missing week throws", () => {
    expect(evaluateWeek({ ...plan, emiP: 0 }, weeks([1]), 1, params).emiCoverage).toBeNull();
    expect(() => evaluateWeek(plan, weeks([1]), 2, params)).toThrow();
    expect(evaluateWeek({ ...plan, unitsPerDay: 0 }, weeks([1]), 1, params).rollingRatio).toBe(0);
  });
  it("property: selling more never makes the status worse", () => {
    const rank = { above_plan: -1, on_track: 0, watch: 1, at_risk: 2 } as const;
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 200 }), { minLength: 1, maxLength: 6 }), fc.integer({ min: 1, max: 50 }), (units, extra) => {
        const base = evaluateWeek(plan, weeks(units), units.length, params);
        const more = evaluateWeek(plan, weeks(units.map((u, i) => (i === units.length - 1 ? u + extra : u))), units.length, params);
        return rank[more.status] <= rank[base.status];
      }),
    );
  });
});

describe("Meena's 12-week sample series (simulated)", () => {
  it("is on track, then watch, and first hits AT RISK in week 6, then recovers", async () => {
    const llm = await getLLM();
    const history: WeekInput[] = [];
    const statuses: string[] = [];
    for (let w = 1; w <= 12; w++) {
      history.push(simulatedWeek(meena, w));
      statuses.push((await evaluateAndDescribe(llm, meena, history, w, "hi")).result.status);
    }
    expect(statuses.indexOf("at_risk")).toBe(5); // week 6
    expect(statuses.slice(0, 4)).toEqual(["on_track", "on_track", "on_track", "on_track"]);
    expect(statuses[4]).toBe("watch");
    expect(statuses[11]).toBe("on_track");
    expect(loadDemoSeries()).toHaveLength(12);
    expect(() => simulatedWeek(meena, 13)).toThrow();
  });
  it("week 6 (at risk) gives exactly one suggestion, the bank branch, and a note with engine numbers only", async () => {
    const history = [1, 2, 3, 4, 5, 6].map((w) => simulatedWeek(meena, w));
    const r = await evaluateAndDescribe(await getLLM(), meena, history, 6, "hi");
    expect(r.fixId).toBe("at_risk_bank");
    expect(r.message.hi).not.toContain(r.fixHi);
    expect(r.message.hi).toContain("हफ़्ता 6");
    expect(r.message.hi).toContain("ख़तरा");
    expect(r.message.hi).toContain(`₹${Math.round(plan.emiP / 100).toLocaleString("en-IN")}`);
    expect(r.message.en).toContain("Week 6");
    expect(r.message.en).toContain("At risk");
    expect(isPureLanguage(r.message.hi, "hi")).toBe(true);
    expect(isPureLanguage(r.message.en, "en")).toBe(true);
  });
});

describe("fixes", () => {
  it("by status first; the problem decides the fix only on 'watch'", () => {
    expect(pickAdvice("on_track", "low_orders", "tailoring").fix.kind).toBe("growth");
    expect(pickAdvice("watch", "low_orders", "tailoring").fix.id).toBe("watch_low_orders");
    expect(pickAdvice("watch", "none", "tailoring").fix.id).toBe("watch_general");
    expect(pickAdvice("at_risk", "low_orders", "tailoring").fix.kind).toBe("bank");
    expect(() => pickAdvice("unknown" as never, "none", "tailoring")).toThrow();
  });
  it("'Fewer orders' gives advice for her kind of business", () => {
    expect(pickAdvice("watch", "low_orders", "tailoring").fix.en).toMatch(/new designs/);
    expect(pickAdvice("watch", "low_orders", "snacks").fix.en).toMatch(/taste packets.*grocery/);
    expect(pickAdvice("watch", "low_orders", "beauty_parlour").fix.en).toMatch(/customers who have not visited/);
  });
  it("no tailoring words in any advice a snack or parlour owner can get, in either language", () => {
    const tailoring = /design|boutique|stitch|cloth|new work|piece|leftover|डिज़ाइन|बुटीक|सिलाई|कपड़|नए काम|बचे हुए/i;
    const { problems, fixes } = loadFixes();
    for (const business of ["snacks", "beauty_parlour"] as const) {
      const list = fixes.filter((f) => !f.business || f.business.includes(business));
      for (const f of list) expect(`${f.en} ${f.hi}`, `${business}/${f.id}`).not.toMatch(tailoring);
    }
    for (const business of BUSINESS_TYPES)
      for (const { id: problem } of problems) {
        // two for each problem, both for her business, so a second weak week can get different advice
        const own = fixes.filter((f) => f.status.includes("watch") && (f.problem ?? "none") === problem && (!f.business || f.business.includes(business)));
        expect(own.length, `${business}/${problem}`).toBeGreaterThanOrEqual(2);
        const first = pickAdvice("watch", problem, business).fix;
        expect(own).toContainEqual(first);
        const next = pickAdvice("watch", problem, business, { status: "on_track", problem, fixId: first.id });
        expect(own).toContainEqual(next.fix);
        expect(next.fix.id).not.toBe(first.id);
      }
    for (const f of fixes) expect(isPureLanguage(f.en, "en") && isPureLanguage(f.hi, "hi"), f.id).toBe(true);
  });
  it("the stored check-in uses the business in her file", async () => {
    const sunita = fileFor("sunita");
    const low = Math.round(weeklyPlanUnits(chosenEvaluation(sunita).plan, 6, 1) * 0.7);
    const r = await evaluateAndDescribe(null, sunita, [{ week: 1, unitsSold: low, daysWorked: 6, problem: "low_orders" }], 1, "en");
    expect(r.result.status).toBe("watch");
    expect(r.fixId).toBe("watch_low_orders_snacks");
    expect(r.fixEn).not.toMatch(/design|boutique/i);
  });
});

describe("LLM wording is number-checked", () => {
  afterEach(() => overrideMock("checkin.fix", null));
  it("by default the note is written by code: the AI cannot turn an estimate into a promise", async () => {
    vi.stubEnv("AI_REWRITES", "false");
    resetSettings();
    try {
      overrideMock("checkin.fix", () => "You will keep this money every month.");
      const r = await evaluateAndDescribe(await getLLM(), meena, [simulatedWeek(meena, 1)], 1, "en");
      expect(r.message.en).toMatch(/If sales grow as planned/);
    } finally {
      vi.unstubAllEnvs();
      resetSettings();
    }
  });
  it("an invented number falls back to the template", async () => {
    overrideMock("checkin.fix", () => "हफ़्ता 1: आपकी बचत Rs 45,678 है।");
    const r = await evaluateAndDescribe(await getLLM(), meena, [simulatedWeek(meena, 1)], 1, "hi");
    expect(r.message.hi).not.toContain("45,678");
    expect(r.message.hi).toContain("हफ़्ता 1");
  });
  it("a suggestion in romanised Hindi is rejected in Hindi mode", async () => {
    overrideMock("checkin.fix", () => "Hafta 1: sab theek hai, kisht bharte rahiye.");
    const r = await evaluateAndDescribe(await getLLM(), meena, [simulatedWeek(meena, 1)], 1, "hi");
    expect(isPureLanguage(r.message.hi, "hi")).toBe(true);
    expect(r.message.hi).toContain("हफ़्ता 1");
  });
});

describe("check-ins API", () => {
  const app = createApp();
  let fid: string;
  let h: Record<string, string>;
  let hEn: Record<string, string>;
  let fidEn: string;
  beforeAll(async () => {
    await startTestDb();
    ({ fid, h } = await signUp(app, { persona: "meena", lang: "hi" }));
    ({ fid: fidEn, h: hEn } = await signUp(app, { persona: "meena", lang: "en" }));
  });
  afterAll(stopTestDb);

  it("a real weekly entry is stored and evaluated", async () => {
    const r = await request(app).post(`/api/checkins/${fid}`).set(h).send({ unitsSold: 42, daysWorked: 6, problem: "none" });
    expect(r.status).toBe(201);
    expect(r.body.result.status).toBe("on_track");
    expect((await request(app).post(`/api/checkins/${fid}`).set(h).send({ unitsSold: 1, daysWorked: 9, problem: "none" })).status).toBe(400);
    expect((await request(app).post(`/api/checkins/${fid}`).set(h).send({ unitsSold: 1, daysWorked: 1, problem: "aliens" })).status).toBe(400);
  });
  it("simulate week 6 fills weeks 2-6 as Simulated and reaches at risk", async () => {
    const r = await request(app).post(`/api/checkins/${fid}/simulate`).set(h).send({ toWeek: 6 });
    expect(r.body.simulated).toBe(true);
    expect(r.body.weeks).toHaveLength(6);
    expect(r.body.weeks[0].simulated).toBe(false); // her real week 1 is kept
    expect(r.body.weeks.slice(1).every((w: { simulated: boolean }) => w.simulated)).toBe(true);
    expect(r.body.weeks[5].result.status).toBe("at_risk");
    const g = await request(app).get(`/api/checkins/${fid}`).set(h);
    expect(g.body.nextWeek).toBe(7);
    expect(g.body.problems.length).toBeGreaterThan(3);
  });
  it("reset, finished after 13 weeks, and 404 without a file", async () => {
    await request(app).post(`/api/checkins/${fid}/reset`).set(h);
    await request(app).post(`/api/checkins/${fid}/simulate`).set(h).send({ toWeek: 12 });
    expect((await request(app).post(`/api/checkins/${fid}`).set(h).send({ unitsSold: 80, daysWorked: 6, problem: "none" })).status).toBe(201);
    expect((await request(app).post(`/api/checkins/${fid}`).set(h).send({ unitsSold: 80, daysWorked: 6, problem: "none" })).status).toBe(409);
    const other = await signUp(app);
    expect((await request(app).get(`/api/checkins/${other.fid}`).set(other.h)).status).toBe(404);
  });
  it("needs a login, and nobody can open another founder's check-ins", async () => {
    expect((await request(app).get(`/api/checkins/${fid}`)).status).toBe(401);
    expect((await request(app).get(`/api/checkins/${fid}`).set(hEn)).status).toBe(403);
  });
  it("shows notes, fixes and problems in her language only", async () => {
    const r = await request(app).post(`/api/checkins/${fidEn}/simulate`).set(hEn).send({ toWeek: 2 });
    for (const w of r.body.weeks) {
      expect(isPureLanguage(w.message, "en")).toBe(true);
      expect(isPureLanguage(w.fix, "en")).toBe(true);
    }
    const g = await request(app).get(`/api/checkins/${fidEn}`).set(hEn);
    expect(g.body.problems.every((p: { label: string }) => isPureLanguage(p.label, "en"))).toBe(true);
    const gh = await request(app).get(`/api/checkins/${fid}`).set(h);
    expect(gh.body.weeks.every((w: { message: string }) => isPureLanguage(w.message, "hi"))).toBe(true);
  });
});

describe("parse-number utility", () => {
  const app = createApp();
  let h: Record<string, string>;
  beforeAll(async () => {
    await startTestDb();
    ({ h } = await signUp(app));
  });
  afterAll(stopTestDb);
  it("parses spoken Hindi numbers", async () => {
    const parse = (text: string) => request(app).post("/api/util/parse-number").set(h).send({ text });
    expect((await parse("assi kapde")).body.value).toBe(80);
    expect((await parse("अस्सी कपड़े")).body.value).toBe(80);
    expect((await parse("kuch nahi pata")).body.value).toBeNull();
    expect((await parse("")).status).toBe(400);
  });
});
