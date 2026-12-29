/** Chat problems found in the December browser retest (items 2, 3, 4, 6 and 7). */
import { beforeEach, describe, expect, it } from "vitest";
import { handleAnswer, type InterviewState, newState, progressOf, startInterview } from "../../src/interview/flow.js";
import { amountPairs } from "../../src/interview/pairs.js";
import { extractFacts } from "../../src/interview/ruleExtract.js";
import { MockLLM } from "../../src/llm/mock.js";
import type { LLMProvider } from "../../src/llm/types.js";
import { benchLookup } from "../../src/services/bench.js";
import { formFromState } from "../../src/services/business.js";
import "../../src/llm/mockHandlers.js";

const FIRST = "My name is Sunita, I am 28 years old and I want to start a namkeen making unit in Nashik city";
let calls = 0;
const counting: LLMProvider = (() => {
  const inner = new MockLLM();
  return {
    name: "counting",
    supportsVision: false,
    text: (r) => (calls++, inner.text(r)),
    structured: (r) => (calls++, inner.structured(r)),
    vision: (r) => (calls++, inner.vision(r)),
  } as LLMProvider;
})();
let state: InterviewState;
const say = (text: string) => handleAnswer(counting, state, text, benchLookup);
const val = (id: string) => state.values[id]?.value;
/** Answer everything before the equipment questions. */
async function upToEquipment() {
  await say(FIRST);
  await say("yes"); // a woman entrepreneur
  return say("general, I studied till 10th");
}
beforeEach(async () => {
  calls = 0;
  state = newState();
  await startInterview(counting, state, benchLookup);
});

describe("2: several facts in any message, not only the first", () => {
  it("'general, I studied till 10th' saves both, and education is not asked", async () => {
    await say(FIRST);
    const q = await say("yes");
    expect(q.field).toBe("social_category");
    const r = await say("general, I studied till 10th");
    expect(val("social_category")).toBe("general");
    expect(val("education")).toBe("10th");
    expect(r.text.en).toMatch(/general/i);
    expect(r.text.en).toMatch(/10th/);
    expect(r.field).toBe("capex.fryer");
  });
  it("works in Hindi and in romanised Hindi", () => {
    expect(extractFacts("ओबीसी, दसवीं तक पढ़ी हूँ")).toMatchObject({ social_category: "obc", education: "10वीं" });
    expect(extractFacts("main OBC hoon, barahvi pass, koi loan nahi hai")).toMatchObject({ social_category: "obc", education: "12th", existing_loans: false });
    expect(extractFacts("SC category, B.A. pass")).toMatchObject({ social_category: "sc", education: "B.A." });
    expect(extractFacts("I am a woman, I have a loan running")).toMatchObject({ is_woman: true, existing_loans: true });
  });
  it("takes nothing she did not clearly say", () => {
    expect(extractFacts("I am 10th pass")).not.toHaveProperty("age");
    expect(extractFacts("My name is Meena Jain")).not.toHaveProperty("social_category");
    expect(extractFacts("I want to open a general store")).not.toHaveProperty("social_category");
    expect(extractFacts("main silai sikh rahi hoon")).not.toHaveProperty("social_category");
    expect(extractFacts("I want a loan for my shop")).not.toHaveProperty("existing_loans");
    expect(extractFacts("meri ma silai karti hai")).not.toHaveProperty("education");
  });
  it("a fact that comes with a yes to a read-back is saved too", async () => {
    await say("Meena");
    await say("silai");
    await say("gaon");
    await say("haan");
    await say("34");
    await say("haan, aur main OBC hoon");
    expect(val("age")).toBe(34);
    expect(val("social_category")).toBe("obc");
    expect(state.current).toBe("education");
  });
});

describe("3: each amount goes to its own item", () => {
  const snacks = benchLookup("snacks").standard_capex_items;
  const pairs = (t: string, current = "capex.fryer") => amountPairs(t, snacks, current).map((p) => [p.name ?? p.field, p.value]);

  it("fryer and burner 25 hazaar, packing machine dedh lakh", async () => {
    await upToEquipment();
    const r = await say("fryer and burner 25 hazaar, packing machine dedh lakh");
    expect(r.kind).toBe("readback");
    for (const s of ["fryer / wok and burner", "₹25,000", "packing (sealing) machine", "₹1,50,000"]) expect(r.text.en.toLowerCase()).toContain(s);
    expect(r.text.en.indexOf("₹25,000")).toBeLessThan(r.text.en.toLowerCase().indexOf("packing"));
    expect(r.text.hi).toContain("₹25,000");
    const next = await say("yes");
    expect(val("capex.fryer")).toBe(25000);
    expect(val("capex.packing_machine")).toBe(150000);
    expect(next.field).toBe("capex.utensils"); // the packing machine is not asked again
  });
  it("a correction names the item and keeps the others", async () => {
    await upToEquipment();
    await say("fryer and burner 25 hazaar, packing machine dedh lakh");
    const r = await say("no, packing machine ek lakh");
    expect(r.text.en).toContain("₹25,000");
    expect(r.text.en).toContain("₹1,00,000");
    await say("yes");
    expect([val("capex.fryer"), val("capex.packing_machine")]).toEqual([25000, 100000]);
  });
  it("after a plain no she is asked which one is wrong, and can correct it", async () => {
    await upToEquipment();
    await say("fryer and burner 25 hazaar, packing machine dedh lakh");
    const r = await say("no");
    expect(r.text.en).toMatch(/which/i);
    await say("fryer 30 hazaar");
    const next = await say("yes");
    expect([val("capex.fryer"), val("capex.packing_machine")]).toEqual([30000, 150000]);
    expect(next.field).toBe("capex.utensils");
  });
  it("a price for another item is not given to the item being asked", async () => {
    await upToEquipment();
    const r = await say("packing machine 1.5 lakh");
    expect(r.text.en.toLowerCase()).toContain("packing");
    const next = await say("yes");
    expect(val("capex.packing_machine")).toBe(150000);
    expect(next.field).toBe("capex.fryer");
  });
  it.each([
    ["25 hazaar ka fryer, dedh lakh ki packing machine", [["capex.fryer", 25000], ["capex.packing_machine", 150000]]],
    ["fryer 25 hazaar aur packing machine dedh lakh", [["capex.fryer", 25000], ["capex.packing_machine", 150000]]],
    ["फ्रायर 25 हज़ार, पैकिंग मशीन डेढ़ लाख, बर्तन 10,000", [["capex.fryer", 25000], ["capex.packing_machine", 150000], ["capex.utensils", 10000]]],
    ["25,000, packing machine 1,50,000", [["capex.fryer", 25000], ["capex.packing_machine", 150000]]],
    ["2 fryers 40 hazaar, packing machine not needed", [["capex.fryer", 40000], ["capex.packing_machine", 0]]],
    ["fryer 25 hazaar, mixer 3000", [["capex.fryer", 25000], ["Mixer", 3000]]],
    ["fryer 25 hazaar nahi 30 hazaar", []], // unclear: the old single-amount path asks again
    ["20 hazaar se 25 hazaar", []],
  ])("%s", (text, expected) => expect(pairs(text)).toEqual(expected));
  it("several monthly costs in one message", async () => {
    await upToEquipment();
    expect(pairs("rent 5000, wages 8000, bijli 1200", "monthly_rent")).toEqual([["monthly_rent", 5000], ["monthly_wages", 8000], ["monthly_utilities", 1200]]);
  });
  it("two extra items in one message are both added; a set price is not changed by an extra item", async () => {
    await upToEquipment();
    await say("fryer 25 hazaar, packing machine dedh lakh, utensils 10 hazaar");
    const q = await say("yes");
    expect(q.field).toBe("capex_extra");
    await say("mixer 3000, weighing scale 1500");
    await say("yes");
    expect(state.extraItems).toEqual([{ name: "Mixer", amount: 3000 }, { name: "Weighing Scale", amount: 1500 }]);
    expect(val("capex.utensils")).toBe(10000);
  });
});

describe("4: the counter moves after every saved answer", () => {
  it("counts every question of the chat, and goes up with each answer", async () => {
    const seen = [progressOf(state, benchLookup)];
    for (const a of [FIRST, "yes", "general", "10th", "25 hazaar", "yes", "dedh lakh", "yes", "not needed", "no", "40", "yes"]) {
      await say(a);
      seen.push(progressOf(state, benchLookup));
    }
    const n = seen.map((p) => p.answered);
    expect(n).toEqual([0, 5, 6, 7, 8, 8, 9, 9, 10, 11, 12, 12, 13]); // a read-back is saved at her "yes"
    expect(new Set(seen.map((p) => p.total)).size).toBe(1);
  });
  it("is full exactly when the chat is complete", async () => {
    for (const a of [FIRST, "yes", "general", "10th", "25000", "yes", "150000", "yes", "not needed", "no", "40", "yes", "15", "yes", "200", "yes", "80", "yes", "none", "none", "1200", "yes", "none", "5000", "yes"]) {
      await say(a);
      const p = progressOf(state, benchLookup);
      expect(p.answered).toBeLessThan(p.total);
    }
    await say("no");
    expect(state.done).toBe(true);
    const p = progressOf(state, benchLookup);
    expect(p.answered).toBe(p.total);
  });
});

describe("6: simple answers do not wait for the LLM", () => {
  it("a whole interview of simple answers makes no LLM call", async () => {
    for (const a of ["Sunita", "namkeen", "shahar", "haan", "28", "haan", "OBC", "10th", "Nashik", "pachees hazaar", "haan", "packing machine dedh lakh", "haan", "nahi chahiye", "nahi", "chalis", "haan", "15 rupaye", "haan", "200", "haan", "अस्सी", "हाँ", "none", "none", "1200", "yes", "none", "5000", "yes", "no"]) await say(a);
    expect(state.done).toBe(true);
    expect(calls).toBe(0);
    expect([val("name"), val("location"), val("expected_units_per_day"), val("price_per_unit")]).toEqual(["Sunita", "Nashik", 80, 40]);
  });
  it("free-form text still goes to the LLM", async () => {
    await say(FIRST);
    await say("well my husband helps but mostly it is my own work and I decide everything");
    expect(calls).toBe(1);
  });
  it("'I do not know' is not taken as zero", async () => {
    await upToEquipment();
    await say("pata nahi");
    expect(val("capex.fryer")).toBeUndefined();
  });
});

describe("7: the work in a few words", () => {
  it("is a short description, not her whole message", async () => {
    await say("My name is Sunita, I am 28 years old and I want to start making namkeen packets in Nashik city");
    expect(val("activity")).toBe("Making namkeen packets");
  });
  it("is in the language she wrote in", async () => {
    await say("मेरा नाम मीना है और मैं ब्लाउज़ की सिलाई का काम शुरू करना चाहती हूँ");
    expect(val("activity")).toBe("ब्लाउज़ की सिलाई");
  });
  it("a chat message stored by an earlier version is shown as a short description in the form", async () => {
    await say(FIRST);
    state.values.activity = { value: FIRST.slice(0, 120), confidence: 1, confirmed: true };
    expect(formFromState(state).activity).toBe("Making namkeen");
  });
});
