/** One long sentence: the AI finds the facts, her own words decide what is kept, amounts are always read back. */
import { describe, expect, it } from "vitest";
import { extractFacts } from "../../src/interview/ruleExtract.js";
import { handleAnswer, type InterviewState, newState, startInterview } from "../../src/interview/flow.js";
import { getLLM } from "../../src/llm/index.js";
import type { LLMProvider } from "../../src/llm/types.js";
import { benchLookup as bench } from "../../src/services/bench.js";

const reads = async (sentence: Record<string, unknown>) => {
  const mock = await getLLM();
  return Object.assign(Object.create(mock) as LLMProvider, {
    structured: async (req: { task: string; schema: { parse: (v: unknown) => unknown } }) => (req.task === "interview.sentence" ? req.schema.parse(sentence) : mock.structured(req as never)),
  });
};
const begin = async (): Promise<InterviewState> => {
  const s = newState();
  await startInterview(await getLLM(), s, bench);
  return s;
};
const v = (s: InterviewState, f: string) => s.values[f]?.value;

describe("facts by rules", () => {
  it("the town, not the word 'near'", () => {
    expect(extractFacts("मैं सतारा के पास गाँव में रहती हूँ")).toMatchObject({ location: "सतारा", area: "rural" });
    expect(extractFacts("main Satara ke paas ek gaon mein rehti hoon")).toMatchObject({ location: "Satara", area: "rural" });
  });
  it("'I am Farida, 41' is a name and an age; 'I am Indian' is not a name", () => {
    expect(extractFacts("I am Farida, 41, I want to open a beauty parlour in Nagpur city, I am a graduate")).toMatchObject({ name: "Farida", age: 41, location: "Nagpur", education: "Graduate" });
    expect(extractFacts("I am Indian, and I sew").name).toBeUndefined();
  });
});

describe("a list of short facts", () => {
  it("'woman, OBC, 10th pass, no loan' says no only to the loan", async () => {
    const s = newState();
    await startInterview(await getLLM(), s, bench);
    await handleAnswer(await reads({}), s, "मेरा नाम रेखा है, मैं 34 साल की हूँ, सतारा के पास गाँव में रहती हूँ और सिलाई का काम शुरू करना चाहती हूँ", bench);
    await handleAnswer(await reads({}), s, "महिला, ओबीसी, दसवीं पास, कोई लोन नहीं", bench);
    expect([v(s, "is_woman"), v(s, "social_category"), v(s, "education"), v(s, "existing_loans"), v(s, "location")]).toEqual([true, "obc", "10वीं", false, "सतारा"]);
  });
});

describe("a long sentence read by the AI", () => {
  it("prices and daily sales are read back together, then saved", async () => {
    const s = await begin();
    await handleAnswer(await reads({}), s, "mera naam Asha hai, umar 29, papad aur namkeen banati hu Pune city me", bench);
    const llm = await reads({ price_per_unit: 40, raw_material_per_unit: 22, expected_units_per_day: 60 });
    const r = await handleAnswer(llm, s, "roz 60 packet bechungi, ek packet 40 rupaye, 22 ka maal lagta hai", bench);
    expect(r.expects).toBe("yesno");
    expect(r.text.en).toMatch(/₹40.*₹22.*daily sales 60\b/);
    expect(r.text.en).not.toContain("₹60");
    expect(v(s, "price_per_unit")).toBeUndefined();
    await handleAnswer(llm, s, "haan", bench);
    expect([v(s, "price_per_unit"), v(s, "raw_material_per_unit"), v(s, "expected_units_per_day")]).toEqual([40, 22, 60]);
  });
  it("what she did not say is dropped", async () => {
    const s = await begin();
    await handleAnswer(await reads({ name: "Priya", age: 30, location: "Mumbai", social_category: "sc", price_per_unit: 500 }), s, "namaste ji mujhe silai ka kaam shuru karna hai", bench);
    for (const f of ["name", "age", "location", "social_category", "price_per_unit"]) expect(v(s, f), f).toBeUndefined();
    expect(v(s, "business_type")).toBe("tailoring");
  });
});

describe("while she confirms several amounts", () => {
  it("'no rent, I work from home' adds the rent as 0 instead of asking which price is wrong", async () => {
    const s = await begin();
    await handleAnswer(await reads({}), s, "mera naam Asha hai, umar 29, papad aur namkeen banati hu Pune city me", bench);
    await handleAnswer(await reads({ price_per_unit: 40, raw_material_per_unit: 22, expected_units_per_day: 60 }), s, "roz 60 packet bechungi, ek packet 40 rupaye, 22 ka maal lagta hai", bench);
    const r = await handleAnswer(await reads({}), s, "kiraya nahi hai ghar se karungi", bench);
    expect(r.text.en).toMatch(/₹40.*₹22.*60.*rent ₹0/);
  });
  it("Hindi nouns change before का: एक कपड़े का दाम", async () => {
    const s = await begin();
    await handleAnswer(await reads({}), s, "मेरा नाम रेखा है, मैं 34 साल की हूँ और सिलाई का काम शुरू करना चाहती हूँ", bench);
    const r = await handleAnswer(await reads({ price_per_unit: 250, expected_units_per_day: 8 }), s, "मैं रोज़ 8 ब्लाउज़ बनाऊँगी और एक ब्लाउज़ 250 रुपये का", bench);
    expect(r.text.hi).toContain("एक कपड़े का दाम ₹250");
  });
});

describe("yes or no", () => {
  const atWoman = async () => {
    const s = await begin();
    await handleAnswer(await reads({}), s, "mera naam Asha hai, umar 29, papad aur namkeen banati hu Pune city me", bench);
    expect(s.current).toBe("is_woman");
    return s;
  };
  it("'no rent, I work from home' does not make her 'not a woman entrepreneur'", async () => {
    const s = await atWoman();
    const r = await handleAnswer(await getLLM(), s, "kiraya nahi hai ghar se karungi", bench);
    expect(v(s, "is_woman")).toBeUndefined();
    expect(r.text.hi).not.toMatch(/[।?][^\s]/); // a space between the two sentences
  });
  it.each(["nahi", "नहीं", "no, my husband will run it", "nahi mere pati chalayenge"])("a real no counts: %s", async (said) => {
    const s = await atWoman();
    await handleAnswer(await getLLM(), s, said, bench);
    expect(v(s, "is_woman")).toBe(false);
  });
});
