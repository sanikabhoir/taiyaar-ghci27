/** C13/C14/item 27: the weekly note uses ₹, the right unit noun, and praises once (the suggestion has the praise). */
import { describe, expect, it } from "vitest";
import { loadBenchmark, loadPersona, unitWords } from "../../src/config/data.js";
import { checkinParamsFromConfig, paramsFromConfig } from "../../src/config/engineParams.js";
import type { ProjectFileDoc } from "../../src/db/repositories.js";
import { evaluateWeek } from "../../src/engine/checkin.js";
import { groupIndian } from "../../src/engine/money.js";
import { ProjectInputSchema } from "../../src/engine/types.js";
import { evaluateProject } from "../../src/engine/verdict.js";
import { getLLM } from "../../src/llm/index.js";
import { evaluateAndDescribe, messageTemplate } from "../../src/checkins/service.js";

const input = ProjectInputSchema.parse(loadPersona("sunita").project);
const result = evaluateProject(input, paramsFromConfig(), loadBenchmark(input.businessType));
const file: ProjectFileDoc = { founderId: "t", input, result, profile: { name: "Sunita", education: "", location: "", existingLoans: false }, verdict: result.verdict, texts: {}, profileVersion: "t", plan: "full" };
const plan = result.full.plan;
const PRAISE = /well done|बहुत बढ़िया|शाबाश/i;

describe("week 1 above plan", () => {
  const week = [{ week: 1, unitsSold: Math.round(plan.unitsPerDay * 6 * 1.3), daysWorked: 6, problem: "none" }];
  it("the note has ₹ amounts, no 'Rs', and the plural unit noun", () => {
    const r = evaluateWeek(plan, week, 1, checkinParamsFromConfig());
    const u = unitWords(input.businessType);
    const en = messageTemplate(r, u, "en");
    const hi = messageTemplate(r, u, "hi");
    expect(en).toMatch(/₹[\d,]+/);
    expect(en).not.toMatch(/\bRs\b/);
    expect(hi).not.toMatch(/\bRs\b/);
    expect(en).toContain(`${groupIndian(r.unitsSold)} ${u.many.en} sold in 6 days`);
    expect(hi).toContain(`${groupIndian(r.unitsSold)} ${u.many.hi}`);
  });
  it("'Well done!' appears once: in the suggestion, not also in the note", async () => {
    for (const lang of ["en", "hi"] as const) {
      const c = await evaluateAndDescribe(await getLLM(), file, week, 1, lang);
      expect(c.result.status).toBe("above_plan");
      expect(lang === "en" ? c.fixEn : c.fixHi).toMatch(PRAISE);
      expect(c.message[lang]).not.toMatch(PRAISE);
    }
  });
});
