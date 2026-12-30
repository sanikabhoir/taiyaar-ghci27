/** PMEGP rules from the official guideline, and the Mudra category edges. */
import { describe, expect, it } from "vitest";
import { paramsFromConfig } from "../../src/config/engineParams.js";
import { matchExcludedActivity, mudraCategory, type ProjectInputRaw, runEngine, toPaise } from "../../src/engine/index.js";
import { passedClass8 } from "../../src/interview/education.js";
import { buildChecklist, buildTodo } from "../../src/services/checklist.js";
import { schemeNotice } from "../../src/services/schemeStatus.js";

const params = paramsFromConfig();
// the demo founder's plan
const BASE: ProjectInputRaw = {
  scheme: "pmegp", businessType: "snacks", sector: "manufacturing", area: "urban", age: 28, gender: "female",
  capexItems: [{ name: "Fryer", amount: 80000 }], pricePerUnit: 40, rawMaterialPerUnit: 22, expectedUnitsPerDay: 80, dailyCapacity: 150,
  monthlyRent: 4000, monthlyWages: 6000, monthlyUtilities: 1500, monthlyOtherFixed: 500, monthlyHouseholdDrawings: 6000,
};
const run = (over: Partial<ProjectInputRaw> = {}) => runEngine({ ...BASE, ...over }, params);
const big = (rupees: number) => ({ capexItems: [{ name: "Machines", amount: rupees }], expectedUnitsPerDay: 1500, dailyCapacity: 2000 });

describe("Mudra categories join up", () => {
  it.each([[50000, "shishu"], [50000.4, "kishore"], [500000, "kishore"], [500000.5, "tarun"], [1000000.01, "tarun_plus"], [2000000, "tarun_plus"], [2000000.01, null]])("₹%s", (rupees, id) => {
    expect(mudraCategory(toPaise(rupees), params)).toBe(id);
  });
});

describe("training", () => {
  it("is not compulsory up to ₹2 lakh, short up to ₹5 lakh, long above", () => {
    expect(run().edpTraining).toEqual({ required: false, course: "short" });
    expect(run({ capexItems: [{ name: "Fryer", amount: 200000 }] }).edpTraining).toEqual({ required: true, course: "short" });
    expect(run({ capexItems: [{ name: "Fryer", amount: 600000 }] }).edpTraining).toEqual({ required: true, course: "long" });
  });
  it("the document list says which one applies, once", () => {
    const text = (capex: number) => {
      const r = run({ capexItems: [{ name: "Fryer", amount: capex }] });
      return buildChecklist(r.input, r).filter((d) => d.id === "edp_training").map((d) => d.en);
    };
    expect(text(80000)).toEqual([expect.stringMatching(/not compulsory for projects up to ₹2,00,000/)]);
    expect(text(300000)).toEqual([expect.stringMatching(/required before loan release/)]);
  });
});

describe("class 8", () => {
  const check = (over: Partial<ProjectInputRaw>) => run(over).full.eligibility.find((c) => c.id === "class8");
  it("is asked only above ₹10 lakh (making things) and ₹5 lakh (services)", () => {
    expect(check({ passedClass8: false })).toBeUndefined();
    expect(check({ ...big(1500000), passedClass8: false })?.passed).toBe(false);
    expect(check({ ...big(1500000), passedClass8: true })?.passed).toBe(true);
    expect(check({ capexItems: [{ name: "Chairs", amount: 600000 }], businessType: "beauty_parlour", sector: "service", passedClass8: false })?.passed).toBe(false);
  });
  it("she did not say: told about the rule, not refused", () => {
    const c = check(big(1500000));
    expect(c?.passed).toBe(true);
    expect(c?.messageEn).toMatch(/mark sheet/);
  });
  it("without class 8 a smaller project that fits is offered", () => {
    const r = run({ ...big(1500000), passedClass8: false });
    expect(r.verdict).toBe("READY_WITH_SMALLER_LOAN");
    expect(r.suggested!.plan.means.projectCostP).toBeLessThanOrEqual(toPaise(1000000));
  });
  it.each([
    ["12th pass", true], ["8th", true], ["बारहवीं पास", true], ["आठवीं पास", true], ["B.Com graduate", true], ["१० वीं", true], ["ITI diploma", true],
    ["5th class", false], ["पाँचवीं तक", false], ["पांचवी", false], ["अनपढ़", false], ["never went to school", false], ["8th fail", false], ["७वीं", false],
    ["", null], ["thoda bahut", null],
  ])("%s -> %s", (text, want) => expect(passedClass8(text)).toBe(want));
});

describe("working capital limit", () => {
  it("the amount above 40% of the project cost is worked out; the verdict does not change", () => {
    const r = run();
    // equipment 80,000 allows 53,333.33 of working capital (40% of 1,33,333.33); the plan has 56,000
    expect(r.full.plan.workingCapitalLimit).toEqual({ maxShare: 0.4, overP: 5600000 - 5333333 });
    expect(r.verdict).toBe("READY");
  });
  it("services may use 60%, and Mudra has no such rule", () => {
    expect(run({ businessType: "beauty_parlour", sector: "service" }).full.plan.workingCapitalLimit).toEqual({ maxShare: 0.6, overP: 0 });
    expect(run({ scheme: "mudra" }).full.plan.workingCapitalLimit).toBeNull();
  });
});

describe("negative list in her language", () => {
  it.each(["बीड़ी बनाना", "शराब की दुकान", "तंबाकू", "गुटखा पैकिंग", "Beedi rolling"])("%s is caught", (w) => {
    expect(matchExcludedActivity(w, params.pmegp.excludedActivities)).not.toBeNull();
    expect(run({ activity: w }).verdict).toBe("NOT_YET");
    expect(run({ activity: w }).full.eligibility.find((c) => c.id === "excluded_activity")!.messageEn).not.toMatch(/[\u0900-\u097F]/);
  });
  it.each(["नमकीन बनाना", "पापड़", "सिलाई", "namkeen making"])("%s is allowed", (w) => expect(matchExcludedActivity(w, params.pmegp.excludedActivities)).toBeNull());
});

describe("papers and next steps", () => {
  it("rural certificate only in a village; Udyam comes after applying for PMEGP", () => {
    const ids = (area: "rural" | "urban") => { const r = run({ area }); return buildChecklist(r.input, r).map((d) => d.id); };
    expect(ids("rural")).toContain("rural_certificate");
    expect(ids("urban")).not.toContain("rural_certificate");
    const r = run();
    const todo = buildTodo(r.input, r).map((t) => t.id);
    expect(todo.indexOf("udyam")).toBeGreaterThan(todo.indexOf("pmegp_apply"));
  });
});

describe("where to apply for PMEGP", () => {
  it("she gets the official portal or office, and Mudra as another option with engine figures", () => {
    const r = run();
    const n = schemeNotice(r.input)!;
    expect(n.en).toBe("Apply through the official PMEGP portal or your nearest DIC/KVIC office; check the latest status there.");
    expect(n.hi).toMatch(/DIC\/KVIC/);
    expect(n.url).toBe("https://pmegp.msme.gov.in/");
    const m = run({ scheme: "mudra" }).full.plan;
    expect(n.mudra).toMatchObject({ category: "kishore", loan: m.means.loanP / 100, ownContribution: m.means.ownContributionP / 100 });
  });
  it("nothing for Mudra, and no Mudra figures when Mudra does not work either", () => {
    expect(schemeNotice(run({ scheme: "mudra" }).input)).toBeNull();
    expect(schemeNotice(run({ pricePerUnit: 10 }).input)!.mudra).toBeNull();
  });
});

describe("nothing to buy", () => {
  it("PMEGP needs some machine or equipment; Mudra can still lend for raw material and costs", () => {
    const none = { capexItems: [{ name: "Equipment", amount: 0 }] };
    const r = run(none);
    expect(r.verdict).toBe("NOT_YET");
    expect(r.reasons[0].code).toBe("eligibility_no_equipment");
    expect(r.reasons[0].fixEn).toMatch(/Add the machines/);
    expect(run({ ...none, scheme: "mudra" }).verdict).not.toBe("NOT_YET");
  });
  it("a plan with no costs at all is not 'ready' for a loan of ₹0", () => {
    const r = run({ scheme: "mudra", capexItems: [{ name: "Equipment", amount: 0 }], rawMaterialPerUnit: 0, expectedUnitsPerDay: 0, monthlyRent: 0, monthlyWages: 0, monthlyUtilities: 0, monthlyOtherFixed: 0, monthlyHouseholdDrawings: 0 });
    expect(r.verdict).toBe("NOT_YET");
    expect(r.reasons[0].code).toBe("eligibility_nothing_to_borrow");
  });
});
