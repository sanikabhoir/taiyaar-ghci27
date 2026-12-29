import { recommendScheme } from "../../src/engine/verdict.js";
import { loadBenchmark } from "../../src/config/data.js";
import { beforeAll, describe, expect, it } from "vitest";
import { listPersonas, loadBenchmarkFile, type PersonaFile } from "../../src/config/data.js";
import { paramsFromConfig } from "../../src/config/engineParams.js";
import { ProjectInputSchema } from "../../src/engine/types.js";
import { fieldDef } from "../../src/interview/fields.js";
import {
  type BenchmarkLookup,
  extractField,
  handleAnswer,
  type InterviewState,
  newState,
  nextField,
  profileOf,
  type Reply,
  startInterview,
  toProjectInput,
} from "../../src/interview/flow.js";
import { ruleExtract } from "../../src/interview/ruleExtract.js";
import { nextScriptedAnswer } from "../../src/interview/script.js";
import { languageProblems } from "../../src/lib/lang.js";
import { getLLM } from "../../src/llm/index.js";
import type { LLMProvider } from "../../src/llm/types.js";

const bench: BenchmarkLookup = (t) => loadBenchmarkFile(t);
let llm: LLMProvider;
beforeAll(async () => {
  llm = await getLLM();
});

async function runPersona(p: PersonaFile) {
  let state: InterviewState = newState();
  let reply: Reply = await startInterview(llm, state, bench);
  for (let turn = 0; turn < 200 && reply.kind !== "done"; turn++) {
    const answer = nextScriptedAnswer(p.script, state, reply);
    if (answer === null) throw new Error(`no scripted answer for ${reply.field} (${reply.text.en})`);
    // simulate stop-and-resume: the state survives a JSON round-trip (it is stored in MongoDB)
    state = JSON.parse(JSON.stringify(state));
    reply = await handleAnswer(llm, state, answer, bench);
    if (reply.kind === "clarify") throw new Error(`did not understand ${reply.field}: "${answer}"`);
  }
  return { state, reply };
}

describe("interview: each persona's scripted answers fill the schema completely", () => {
  for (const p of listPersonas()) {
    it(`${p.name}`, async () => {
      const { state, reply } = await runPersona(p);
      expect(reply.kind).toBe("done");
      expect(state.done).toBe(true);
      expect(nextField(state, bench)).toBeNull();
      const got = ProjectInputSchema.parse(toProjectInput(state, bench));
      const want = ProjectInputSchema.parse(p.project);
      for (const k of [
        "businessType", "sector", "area", "age", "gender", "socialCategory", "pricePerUnit",
        "rawMaterialPerUnit", "expectedUnitsPerDay", "dailyCapacity", "monthlyRent", "monthlyWages",
        "monthlyUtilities", "monthlyOtherFixed", "monthlyHouseholdDrawings",
      ] as const) {
        expect(got[k], k).toEqual(want[k]);
      }
      expect(got.capexItems.map((i) => i.amount).sort()).toEqual(want.capexItems.map((i) => i.amount).sort());
      // she is never asked for the scheme: Taiyaar recommends one, and reaches the expected verdict
      expect(state.transcript.some((t) => t.field === "scheme")).toBe(false);
      expect(recommendScheme(got, paramsFromConfig(), loadBenchmark(got.businessType)).result.verdict).toBe(p.expected_verdict);
      expect(profileOf(state).name).toBe(p.name);
      // every number was read back before being stored
      const readbacks = state.transcript.filter((t) => t.role === "taiyaar" && t.text.hi.endsWith("सही है?") && t.text.en.endsWith("Is that right?"));
      expect(readbacks.length).toBeGreaterThanOrEqual(12);
      // every Taiyaar line exists in pure Hindi and pure English
      for (const t of state.transcript) {
        if (t.role !== "taiyaar") continue;
        // her name and place appear exactly as she typed them (allowed in either script)
        const names = [profileOf(state).name, profileOf(state).location];
        expect(languageProblems(t.text.hi, "hi", names), t.text.hi).toEqual([]);
        expect(languageProblems(t.text.en, "en", names), t.text.en).toEqual([]);
      }
    });
  }
});

describe("read-back", () => {
  async function toAge(): Promise<InterviewState> {
    const s = newState();
    await startInterview(llm, s, bench);
    for (const a of ["Meena", "silai ka kaam", "PMEGP", "gaon", "haan"]) await handleAnswer(llm, s, a, bench);
    expect(s.current).toBe("age");
    return s;
  }

  it("reads the number back and stores it only after yes", async () => {
    const s = await toAge();
    const r = await handleAnswer(llm, s, "chautis saal", bench);
    expect(r.kind).toBe("readback");
    expect(r.text.hi).toBe("आपने कहा आपकी उम्र 34 साल है। सही है?");
    expect(r.text.en).toBe("You said you are 34 years old. Is that right?");
    expect(s.values.age).toBeUndefined();
    await handleAnswer(llm, s, "haan", bench);
    expect(s.values.age).toEqual({ value: 34, confidence: 1, confirmed: true });
  });

  it("'nahi' discards the number and asks again", async () => {
    const s = await toAge();
    await handleAnswer(llm, s, "chautis", bench);
    const r = await handleAnswer(llm, s, "nahi", bench);
    expect(r.kind).toBe("question");
    expect(r.text.hi).toContain("दोबारा");
    expect(s.pending).toBeNull();
    expect(s.values.age).toBeUndefined();
    const r2 = await handleAnswer(llm, s, "paintis", bench);
    expect(r2.text.hi).toContain("35");
    await handleAnswer(llm, s, "haan", bench);
    expect(s.values.age?.value).toBe(35);
  });

  it("'nahi, chhattis' reads back the corrected number", async () => {
    const s = await toAge();
    await handleAnswer(llm, s, "chautis", bench);
    const r = await handleAnswer(llm, s, "nahi, chhattis", bench);
    expect(r.kind).toBe("readback");
    expect(r.text.en).toContain("36");
  });

  it("understands answers typed in Devanagari", async () => {
    const s = await toAge();
    const r = await handleAnswer(llm, s, "चौंतीस साल", bench);
    expect(r.kind).toBe("readback");
    expect(r.text.hi).toContain("34");
    await handleAnswer(llm, s, "हाँ", bench);
    expect(s.values.age?.value).toBe(34);
  });

  it("an unclear reply to a read-back asks for yes/no again", async () => {
    const s = await toAge();
    await handleAnswer(llm, s, "chautis", bench);
    const r = await handleAnswer(llm, s, "hmm", bench);
    expect(r.kind).toBe("readback");
    expect(r.text.hi).toContain("हाँ या नहीं");
    expect(r.text.en).toContain("yes or no");
  });

  it("money read-back uses Indian rupee formatting", async () => {
    const s = await toAge();
    for (const a of ["34", "haan", "general", "dasvi", "Ramnagar"]) await handleAnswer(llm, s, a, bench);
    const r = await handleAnswer(llm, s, "ek lakh assi hazaar", bench);
    expect(r.text.hi).toBe("आपने कहा सिलाई मशीन पर ₹1,80,000 ख़र्च होगा। सही है?");
    expect(r.text.en).toBe("You said the sewing machines will cost ₹1,80,000. Is that right?");
  });

  it("an answer with no usable value asks again once, then offers to skip or use the form", async () => {
    const s = await toAge();
    const r1 = await handleAnswer(llm, s, "pata nahi", bench);
    expect(r1.kind).toBe("clarify");
    const r2 = await handleAnswer(llm, s, "hmm", bench);
    expect(r2.kind).toBe("choice");
    expect(r2.text.hi).toContain("फ़ॉर्म");
    expect(r2.text.en).toContain("form");
  });

  it("resume after stopping re-asks the pending read-back", async () => {
    const s = await toAge();
    await handleAnswer(llm, s, "chautis", bench);
    const resumed = JSON.parse(JSON.stringify(s)) as InterviewState;
    const r = await startInterview(llm, resumed, bench);
    expect(r.kind).toBe("readback");
    expect(r.text.hi).toContain("34");
  });


});

describe("extraction (mock LLM fixtures + rules)", () => {
  it("uses the fixture file for phrasings rules cannot handle", async () => {
    const ex = await extractField(llm, fieldDef("business_type"), "business_type", "Main ghar se blouse aur suit sil kar dena chahti hoon", "q");
    expect(ex).toEqual({ value: "tailoring", confidence: 0.95 });
  });
  it("rules: enums, yes/no, money, 'nahi' as zero, extra items", () => {
    expect(ruleExtract(fieldDef("area"), "Gaon mein").value).toBe("rural");
    expect(ruleExtract(fieldDef("area"), "kasba hai").value).toBe("urban");
    expect(ruleExtract(fieldDef("social_category"), "anusuchit jati").value).toBe("sc");
    expect(ruleExtract(fieldDef("is_woman"), "haan").value).toBe(true);
    expect(ruleExtract(fieldDef("monthly_rent"), "apni jagah hai, kiraya nahi").value).toBe(0);
    expect(ruleExtract(fieldDef("monthly_rent"), "pata nahi").value).toBeNull(); // "I do not know" is not zero
    expect(ruleExtract(fieldDef("age"), "umar ka kya").value).toBeNull();
    expect(ruleExtract(fieldDef("age"), "do sau").confidence).toBeLessThan(0.6);
    expect(ruleExtract(fieldDef("name"), "Mera naam Meena Devi hai").value).toBe("Meena Devi");
    expect(ruleExtract(fieldDef("capex_extra"), "ek embroidery machine bhi chahiye, dhai lakh ki")).toEqual({
      value: 250000,
      confidence: 0.85,
      name: "Embroidery Machine",
    });
    expect(ruleExtract(fieldDef("capex_extra"), "nahi").value).toBe(0);
    expect(ruleExtract(fieldDef("capex_extra"), "hmm").value).toBeNull();
    expect(ruleExtract(fieldDef("name"), "").confidence).toBe(0);
  });
  it("a real-LLM number the founder never said gets low confidence", async () => {
    const lying: LLMProvider = {
      name: "lying",
      supportsVision: false,
      text: async () => "",
      structured: async <T,>() => ({ value: 99999, confidence: 0.99 }) as T,
      vision: async <T,>() => ({}) as T,
    };
    const ex = await extractField(lying, fieldDef("monthly_rent"), "monthly_rent", "the owner said he would take teen hazaar if I keep the shop clean and open it early", "q");
    expect(ex.confidence).toBeLessThan(0.6);
    const badEnum: LLMProvider = { ...lying, structured: async <T,>() => ({ value: "bakery", confidence: 0.9 }) as T };
    expect((await extractField(badEnum, fieldDef("business_type"), "business_type", "bakery", "q")).value).toBeNull();
    const broken: LLMProvider = { ...lying, structured: async () => { throw new Error("down"); } };
    expect((await extractField(broken, fieldDef("monthly_rent"), "monthly_rent", "teen hazaar", "q")).value).toBe(3000);
  });
});

describe("privacy", () => {
  it("no interview field asks for Aadhaar, PAN or bank account numbers", async () => {
    const { FIELDS } = await import("../../src/interview/fields.js");
    for (const f of FIELDS) {
      expect(`${f.id} ${f.question.en}`.toLowerCase()).not.toMatch(/aadhaar|aadhar|\bpan\b|account number|ifsc/);
    }
  });
});
