/**
 * A1/A2 across every output: a file saved by the old engine is re-evaluated, and every place that shows
 * the loan uses the full bank loan, with the effective loan after the subsidy as a separate line.
 */
import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { projects } from "../../src/db/repositories.js";
import { ENGINE_VERSION } from "../../src/engine/index.js";
import { signUp } from "../helpers/auth.js";
import { startTestDb, stopTestDb } from "../helpers/db.js";
import { saveSampleFile } from "../../src/services/projectFile.js";

beforeAll(startTestDb);
afterAll(stopTestDb);
const app = createApp();

describe("stored files follow the current engine", () => {
  it("a file saved by an older engine is re-evaluated on read and its cached texts are dropped", async () => {
    const { h, fid } = await signUp(app, { lang: "en" });
    await saveSampleFile(fid, "sunita");
    const now = (await projects.require(fid)).result.full.plan.means;
    // pretend the old engine wrote it: subsidy taken off the loan, a cached explanation, no version
    await mongoose.connection.collection("projectfiles").updateOne(
      { founderId: fid },
      { $set: { "result.full.plan.means.loanP": now.loanP - now.subsidyP, texts: { en: { verdict: { text: "old text Rs 1", source: "llm", at: new Date() } } } }, $unset: { engineVersion: "" } },
    );
    const res = await request(app).get(`/api/project/${fid}`).set(h);
    expect(res.status).toBe(200);
    expect(res.body.facts.loan).toBe(Math.round(now.loanP / 100));
    expect(res.body.explanation).not.toContain("old text");
    const stored = await mongoose.connection.collection("projectfiles").findOne({ founderId: fid });
    expect(stored?.engineVersion).toBe(ENGINE_VERSION);
  });
});

describe("facts: full loan, effective loan, risk, real break-even", () => {
  it("the API facts carry the full loan and the effective loan after the lock-in", async () => {
    const { h, fid } = await signUp(app, { lang: "en" });
    await saveSampleFile(fid, "sunita");
    const f = (await request(app).get(`/api/project/${fid}`).set(h)).body.facts;
    expect(f.loan).toBe(f.projectCost - f.ownContribution);
    expect(f.effectiveLoan).toBe(f.loan - f.subsidy);
    expect(f.subsidyLockInYears).toBe(3);
    expect(Array.isArray(f.risks)).toBe(true);
    // break-even and costs-plus-instalment are real values; "needed" is whole units, rounded up
    expect(f.unitsNeededPerDay).toBe(Math.ceil(f.unitsForCostsAndEmiPerDay));
    expect(f.unitsForCostsAndEmiPerDay).toBeGreaterThan(f.breakEvenUnitsPerDay);
  });
});
