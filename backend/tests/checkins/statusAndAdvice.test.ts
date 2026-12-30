/**
 * Bug 3: weekly check-ins compared weekly sales with a plan in another unit, gave "At risk" with the same
 * "talk to the bank" fix even when sales were high, and printed the suggestion twice.
 */
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { signUp } from "../helpers/auth.js";
import { startTestDb, stopTestDb } from "../helpers/db.js";
import { loadBenchmark, loadPersona } from "../../src/config/data.js";
import { checkinParamsFromConfig, paramsFromConfig } from "../../src/config/engineParams.js";
import type { ProjectFileDoc } from "../../src/db/repositories.js";
import { evaluateWeek, weeklyPlanUnits, type WeekInput } from "../../src/engine/checkin.js";
import { toRupees } from "../../src/engine/money.js";
import { ProjectInputSchema, type Plan } from "../../src/engine/types.js";
import { evaluateProject } from "../../src/engine/verdict.js";
import { getLLM } from "../../src/llm/index.js";
import { evaluateAndDescribe, pickAdvice } from "../../src/checkins/service.js";
import { chosenEvaluation } from "../../src/outputs/facts.js";

const params = checkinParamsFromConfig();
function fileFor(id: string): ProjectFileDoc {
  const input = ProjectInputSchema.parse(loadPersona(id).project);
  const result = evaluateProject(input, paramsFromConfig(), loadBenchmark(input.businessType));
  return { founderId: "t", input, result, profile: { name: id, education: "", location: "", existingLoans: false }, verdict: result.verdict, texts: {}, profileVersion: "t", plan: result.suggested ? "suggested" : "full" };
}
const meena = fileFor("meena");
/** (the slow first months have their own tests: engine/retestMoney.test.ts) */
const plan: Plan = { ...chosenEvaluation(meena).plan, rampUp: [] };
const DAYS = 6;
const perWeek = plan.unitsPerDay * DAYS;
/** Weeks given as a share of the plan for 6 working days. */
const weeks = (ratios: number[], problem = "none"): WeekInput[] => ratios.map((r, i) => ({ week: i + 1, unitsSold: Math.round(r * perWeek), daysWorked: DAYS, problem }));
const BANK = /bank/i;

describe("one unit: weekly plan = planned units per day × days worked that week", () => {
  it("the weekly plan is in the same unit as the weekly sales", () => {
    expect(weeklyPlanUnits(plan, 6, 9)).toBe(plan.unitsPerDay * 6);
    expect(weeklyPlanUnits(plan, 4, 9)).toBe(plan.unitsPerDay * 4);
    const r = evaluateWeek(plan, [{ week: 1, unitsSold: 40, daysWorked: 4, problem: "none" }], 1, params);
    expect(r.expectedUnits).toBe(plan.unitsPerDay * 4); // not the daily plan, not a monthly figure
    expect(r.daysWorked).toBe(4);
    expect(r.unitsSold).toBe(40);
  });

  it("the monthly surplus comes from the rolling average, never from one week", () => {
    const h = weeks([1, 1, 0.4]);
    const r = evaluateWeek(plan, h, 3, params);
    // sales per day worked over the 3 weeks x working days per month (the plan's own rule)
    const perDay = h.reduce((s, w) => s + w.unitsSold, 0) / h.reduce((s, w) => s + w.daysWorked, 0);
    const fromAvg = Math.round(plan.contributionPerUnitP * perDay * plan.workingDaysPerMonth) - plan.fixedMonthlyP - plan.drawingsMonthlyP;
    expect(Math.abs(r.projectedMonthlyProfitP - fromAvg)).toBeLessThanOrEqual(1);
    expect(r.windowWeeks).toBe(3);
    expect(r.windowUnits).toBe(h.reduce((s, w) => s + w.unitsSold, 0));
    expect(r.windowPlanUnits).toBe(perWeek * 3);
  });
});

describe("status from the rolling average (thresholds in config)", () => {
  it("high-sales weeks give 'Above plan' with a growth tip", () => {
    const r = evaluateWeek(plan, weeks([1.3, 1.3, 1.3]), 3, params);
    expect(r.status).toBe("above_plan");
    const a = pickAdvice("above_plan", "none", "tailoring");
    expect(a.fix.kind).toBe("growth");
    expect(a.fix.en).not.toMatch(BANK);
  });

  it("a near-plan week gives 'On track'", () => {
    expect(evaluateWeek(plan, weeks([0.97]), 1, params).status).toBe("on_track");
    expect(evaluateWeek(plan, weeks([1, 1.05, 0.95]), 3, params).status).toBe("on_track");
    expect(pickAdvice("on_track", "none", "tailoring").fix.en).not.toMatch(BANK);
  });

  it("one low week after two high weeks gives 'Watch', not 'At risk'", () => {
    const r = evaluateWeek(plan, weeks([1.3, 1.3, 0.3]), 3, params);
    expect(r.status).toBe("watch");
    expect(r.flags).toContain("this_week_low");
  });

  it("below 70% over the last weeks, or a surplus that does not cover the EMI, is 'At risk'", () => {
    expect(evaluateWeek(plan, weeks([0.5, 0.5, 0.5]), 3, params).status).toBe("at_risk");
    const tight: Plan = { ...plan, emiP: plan.operatingProfitMonthlyP * 2 };
    expect(evaluateWeek(tight, weeks([1, 1, 1]), 3, params).status).toBe("at_risk");
  });

  it("thin EMI margin with sales on plan is 'Watch'", () => {
    const surplus = evaluateWeek({ ...plan, emiP: 0 }, weeks([1, 1, 1]), 3, params).projectedMonthlyProfitP;
    const thin: Plan = { ...plan, emiP: Math.round(surplus / 1.1) }; // covered 1.1x: thin margin
    expect(evaluateWeek(thin, weeks([1, 1, 1]), 3, params).status).toBe("watch");
  });
});

describe("suggestions depend on the status and the problem", () => {
  it("only 'At risk' suggests talking to the bank branch", () => {
    expect(pickAdvice("at_risk", "none", "tailoring").fix.en).toMatch(BANK);
    for (const s of ["above_plan", "on_track", "watch"] as const) for (const p of ["none", "low_orders", "price_pressure", "raw_material_costly", "health_family"])
      expect(pickAdvice(s, p, "tailoring").fix.en, `${s}/${p}`).not.toMatch(BANK);
  });

  it("'Watch' gives a practical fix for the problem she picked", () => {
    expect(pickAdvice("watch", "low_orders", "tailoring").fix.problem).toBe("low_orders");
    expect(pickAdvice("watch", "price_pressure", "tailoring").fix.problem).toBe("price_pressure");
    expect(pickAdvice("watch", "raw_material_costly", "tailoring").fix.problem).toBe("raw_material_costly");
    expect(pickAdvice("watch", "health_family", "tailoring").fix.problem).toBe("health_family");
  });

  it("no repeat in consecutive weeks unless status and problem are unchanged; then it says so", () => {
    const first = pickAdvice("watch", "low_orders", "tailoring");
    const same = pickAdvice("watch", "low_orders", "tailoring", { status: "watch", problem: "low_orders", fixId: first.fix.id });
    expect(same.fix.id).toBe(first.fix.id);
    expect(same.repeated).toBe(true);
    expect(same.text.en).toMatch(/same advice as last week/i);
    expect(same.text.hi).toContain("पिछले हफ़्ते वाली सलाह");
    const changed = pickAdvice("on_track", "none", "tailoring", { status: "on_track", problem: "low_orders", fixId: pickAdvice("on_track", "none", "tailoring").fix.id });
    expect(changed.repeated).toBe(false);
    expect(changed.fix.id).not.toBe(pickAdvice("on_track", "none", "tailoring").fix.id);
  });

  it("the note shows the suggestion once (the note has no suggestion; the fix is shown on its own)", async () => {
    const h = weeks([1.3, 1.3, 1.3]);
    const r = await evaluateAndDescribe(await getLLM(), meena, h, 3, "en");
    expect(r.message.en).not.toContain(r.fixEn);
    expect(r.message.hi).not.toContain(r.fixHi);
    expect(r.message.en).not.toMatch(/Suggestion/);
    // every number in the note comes from the engine
    expect(r.message.en).toContain(`₹${toRupees(r.result.projectedMonthlyProfitP).toLocaleString("en-IN")}`);
    expect(r.message.en).toContain(String(r.result.expectedUnits));
    expect(r.result.status).toBe("above_plan");
    expect(r.fixEn).not.toMatch(BANK);
  });

  it("consecutive check-ins pass the previous advice along", async () => {
    const llm = await getLLM();
    const h = weeks([0.4, 0.4], "low_orders"); // 80% of the month-1 plan, which is half the full one
    const w1 = await evaluateAndDescribe(llm, meena, h, 1, "en");
    const w2 = await evaluateAndDescribe(llm, meena, h, 2, "en", w1);
    expect(w1.result.status).toBe("watch");
    expect(w2.fixId).toBe(w1.fixId);
    expect(w2.fixEn).toMatch(/same advice as last week/i);
  });
});

describe("check-ins API", () => {
  beforeAll(startTestDb);
  afterAll(stopTestDb);
  it("returns the unit and per-week plan; a repeated situation is marked as the same advice", async () => {
    const app = createApp();
    const u = await signUp(app, { persona: "meena", lang: "en" });
    const list0 = await request(app).get(`/api/checkins/${u.fid}`).set(u.h);
    expect(list0.body.unit).toBeTruthy();
    const perDay = list0.body.planPerDay as number;
    const low = Math.round(perDay * 6 * 0.8);
    const w1 = await request(app).post(`/api/checkins/${u.fid}`).set(u.h).send({ unitsSold: low, daysWorked: 6, problem: "low_orders" });
    expect(w1.status).toBe(201);
    expect(w1.body.result.expectedUnits).toBe(Math.round(perDay * 6 * 10) / 10);
    expect(w1.body.result.status).toBe("watch");
    expect(w1.body.repeated).toBe(false);
    const w2 = await request(app).post(`/api/checkins/${u.fid}`).set(u.h).send({ unitsSold: low, daysWorked: 6, problem: "low_orders" });
    expect(w2.body.repeated).toBe(true);
    expect(w2.body.fix).toMatch(/same advice as last week/i);
    expect(w2.body.message).not.toContain(w2.body.fix);
    const w3 = await request(app).post(`/api/checkins/${u.fid}`).set(u.h).send({ unitsSold: Math.round(perDay * 6 * 1.4), daysWorked: 6, problem: "none" });
    expect(w3.body.repeated).toBe(false);
    expect(w3.body.fix).not.toMatch(BANK);
  });
});
