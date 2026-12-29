/**
 * Bug 1 (registration chat loop): "no" to "any other machine?" was recorded as a ₹0 item, read back,
 * and the same question was asked again forever. Also: off-script questions, repeated misses.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { listPersonas, loadBenchmarkFile, type PersonaFile } from "../../src/config/data.js";
import { type BenchmarkLookup, handleAnswer, handleSkip, type InterviewState, newState, type Reply, startInterview } from "../../src/interview/flow.js";
import { ruleExtract } from "../../src/interview/ruleExtract.js";
import { fieldDef } from "../../src/interview/fields.js";
import { nextScriptedAnswer } from "../../src/interview/script.js";
import { languageProblems } from "../../src/lib/lang.js";
import { getLLM } from "../../src/llm/index.js";
import type { LLMProvider } from "../../src/llm/types.js";

const bench: BenchmarkLookup = (t) => loadBenchmarkFile(t);
let mock: LLMProvider;
beforeAll(async () => {
  mock = await getLLM();
});

/** Behaves like the real model did: a plain "no" comes back as the boolean false. */
const realLike = (): LLMProvider => ({
  name: "real-like",
  supportsVision: false,
  text: async () => "",
  structured: async <T,>(req: { context: Record<string, unknown> }) => {
    const answer = String(req.context.answer);
    const field = String(req.context.field);
    if (/^(no|nahi|नहीं|none|nothing)$/i.test(answer.trim())) return { value: false, confidence: 0.95 } as T;
    return ruleExtract(fieldDef(field), answer) as T;
  },
  vision: async <T,>() => ({}) as T,
});

const meena = (): PersonaFile => listPersonas().find((p) => p.id === "meena") ?? listPersonas()[0];

/** Answer Meena's script until the chat asks the given field. */
async function until(llm: LLMProvider, field: string): Promise<{ state: InterviewState; reply: Reply }> {
  const state = newState();
  let reply = await startInterview(llm, state, bench);
  for (let i = 0; i < 200 && reply.field !== field; i++) {
    const a = nextScriptedAnswer(meena().script, state, reply);
    if (a === null) throw new Error(`no answer for ${reply.field}`);
    reply = await handleAnswer(llm, state, a, bench);
  }
  expect(reply.field).toBe(field);
  return { state, reply };
}

const pureBoth = (r: Reply) => {
  expect(languageProblems(r.text.hi, "hi"), r.text.hi).toEqual([]);
  expect(languageProblems(r.text.en, "en"), r.text.en).toEqual([]);
};

describe("'no' ends the equipment list", () => {
  const NO = ["no", "No.", "none", "nothing", "nothing else", "that's all", "no more", "nahi", "nahi chahiye", "bas", "kuch nahi", "नहीं", "बस", "कुछ नहीं", "और कुछ नहीं", "बस इतना ही"];
  for (const provider of ["mock", "real-like"] as const) {
    for (const answer of NO) {
      it(`${provider}: "${answer}" moves on, adds no item and asks no read-back`, async () => {
        const llm = provider === "mock" ? mock : realLike();
        const { state } = await until(llm, "capex_extra");
        const before = state.extraItems.length;
        const r = await handleAnswer(llm, state, answer, bench);
        expect(r.kind).toBe("question");
        expect(r.field).not.toBe("capex_extra");
        expect(r.text.en).not.toMatch(/₹0\b/);
        expect(state.extraDone).toBe(true);
        expect(state.extraItems.length).toBe(before);
        expect(state.pending).toBeNull();
      });
    }
  }

  it("the reported loop: 'no' then 'yes' never records ₹0 and never asks the list question again", async () => {
    const llm = realLike();
    const { state } = await until(llm, "capex_extra");
    await handleAnswer(llm, state, "no", bench);
    await handleAnswer(llm, state, "yes", bench);
    expect(state.extraItems.every((i) => typeof i.amount === "number" && i.amount > 0)).toBe(true);
    const asked = state.transcript.filter((t) => t.role === "taiyaar" && t.field === "capex_extra");
    expect(asked.length).toBe(1);
  });
});

describe("no ₹0 machines or equipment", () => {
  it("a zero price for an extra item is rejected and the real price is asked", async () => {
    const base = realLike();
    const zero: LLMProvider = {
      ...base,
      structured: async <T,>(req: { context: Record<string, unknown> }) =>
        (req.context.field === "capex_extra" ? { value: 0, confidence: 0.9, name: "Table" } : await base.structured(req as never)) as T,
    };
    const { state } = await until(zero, "capex_extra");
    const r = await handleAnswer(zero, state, "table 0 rupees", bench);
    expect(r.field).toBe("capex_extra");
    expect(r.kind).toBe("clarify");
    expect(r.text.en).toMatch(/real price/i);
    expect(state.pending).toBeNull();
    expect(state.extraItems).toEqual([]);
    pureBoth(r);
  });

  it("a zero price for a standard machine is rejected; 'not needed' skips it without a ₹0 read-back", async () => {
    const { state, reply } = await until(mock, reply0Field());
    expect(reply.kind).toBe("question");
    const r0 = await handleAnswer(mock, state, "0 rupees", bench);
    expect(r0.kind).toBe("clarify");
    expect(r0.text.en).toMatch(/real price/i);
    const r1 = await handleAnswer(mock, state, "not needed", bench);
    expect(r1.kind).toBe("question");
    expect(r1.field).not.toBe(reply.field);
    // no read-back of a ₹0 amount anywhere
    expect(state.transcript.some((t) => t.role === "taiyaar" && /₹0\b.*Is that right\?/.test(t.text.en))).toBe(false);
  });

  it("after each item, the chat says what has been added so far, and asks with different words", async () => {
    const { state } = await until(mock, "capex_extra");
    await handleAnswer(mock, state, "embroidery machine 50000", bench);
    const r = await handleAnswer(mock, state, "haan", bench);
    expect(r.field).toBe("capex_extra");
    expect(r.text.en).toMatch(/added so far/i);
    expect(r.text.en).toContain("₹50,000");
    expect(r.text.hi).toContain("₹50,000");
    pureBoth(r);
    await handleAnswer(mock, state, "steam iron 2000", bench);
    const r2 = await handleAnswer(mock, state, "haan", bench);
    expect(r2.text.en).toContain("₹50,000");
    expect(r2.text.en).toContain("₹2,000");
    const r3 = await handleAnswer(mock, state, "no", bench);
    expect(r3.field).not.toBe("capex_extra");
    expect(state.extraItems.map((i) => i.amount)).toEqual([50000, 2000]);
  });
});

function reply0Field() {
  const id = loadBenchmarkFile("tailoring").standard_capex_items[0].id;
  return `capex.${id}`;
}

describe("off-script questions and repeated misses", () => {
  it("an off-script question gets a short answer, says what is still needed, and continues", async () => {
    const { state } = await until(mock, "age");
    const r = await handleAnswer(mock, state, "why are you asking the same question again?", bench);
    expect(r.field).toBe("age");
    expect(r.text.en).toMatch(/still need/i);
    expect(r.text.en).toMatch(/age/i);
    expect(r.text.en).toMatch(/How old are you\?/);
    pureBoth(r);
  });

  it("a question is never repeated word for word more than twice; the second miss offers skip or the form", async () => {
    const { state } = await until(mock, "age");
    const r1 = await handleAnswer(mock, state, "hmm", bench);
    expect(r1.kind).toBe("clarify");
    const r2 = await handleAnswer(mock, state, "kya", bench);
    expect(r2.kind).toBe("choice");
    expect(r2.expects).toBe("choice");
    expect(r2.formField).toBe("age");
    expect(r2.text.en).toMatch(/skip/i);
    expect(r2.text.en).toMatch(/form/i);
    pureBoth(r2);
    await handleAnswer(mock, state, "umm", bench);
    const q = "How old are you?";
    const times = state.transcript.filter((t) => t.role === "taiyaar" && t.text.en.includes(q)).length;
    expect(times).toBeLessThanOrEqual(2);
  });

  it("choosing 'skip' moves to the next question; the form is asked for at the end if a required answer is missing", async () => {
    const { state } = await until(mock, "age");
    await handleAnswer(mock, state, "hmm", bench);
    await handleAnswer(mock, state, "hmm", bench);
    const r = handleSkip(state, bench);
    expect(r.field).not.toBe("age");
    expect(state.skipped).toContain("age");
    let reply = r;
    for (let i = 0; i < 200 && reply.expects !== "none"; i++) {
      const a = nextScriptedAnswer(meena().script, state, reply);
      if (a === null) break;
      reply = await handleAnswer(mock, state, a, bench);
    }
    expect(reply.kind).toBe("form");
    expect(reply.formField).toBe("age");
    expect(state.done).toBe(false);
    pureBoth(reply);
  });

  it("typing 'skip' after the offer also skips", async () => {
    const { state } = await until(mock, "age");
    await handleAnswer(mock, state, "hmm", bench);
    await handleAnswer(mock, state, "hmm", bench);
    const r = await handleAnswer(mock, state, "छोड़ें", bench);
    expect(r.field).not.toBe("age");
  });

  it("repeated unclear replies to a read-back also end in the skip/form offer", async () => {
    const { state } = await until(mock, "age");
    await handleAnswer(mock, state, "chautis", bench);
    await handleAnswer(mock, state, "hmm", bench);
    const r = await handleAnswer(mock, state, "hmm", bench);
    expect(r.kind).toBe("choice");
  });
});

describe("full chat registration with 'no' to extra equipment", () => {
  for (const provider of ["mock", "real-like"] as const) {
    it(`${provider}: completes and the equipment question is asked once`, async () => {
      const llm = provider === "mock" ? mock : realLike();
      const script = meena().script.filter((e) => e.field !== "capex_extra").concat([{ field: "capex_extra", answer: "no" }]);
      const state = newState();
      let reply = await startInterview(llm, state, bench);
      for (let i = 0; i < 200 && reply.kind !== "done"; i++) {
        const a = nextScriptedAnswer(script, state, reply);
        if (a === null) throw new Error(`no answer for ${reply.field}`);
        reply = await handleAnswer(llm, state, a, bench);
      }
      expect(reply.kind).toBe("done");
      expect(state.extraItems).toEqual([]);
      expect(state.transcript.filter((t) => t.role === "taiyaar" && t.field === "capex_extra")).toHaveLength(1);
    });
  }
});

describe("seen with the real model: numbers come back as text", () => {
  /** Like Groq gpt-oss: amounts as strings ("50000", "₹44,000", "1.8 lakh"). */
  const stringy = (target: string, value: string, name?: string): LLMProvider => ({
    ...realLike(),
    structured: async <T,>(req: { context: Record<string, unknown> }) => {
      const field = String(req.context.field);
      if (field === target) return { value, confidence: 0.9, ...(name ? { name } : {}) } as T;
      const ex = ruleExtract(fieldDef(field), String(req.context.answer));
      // every other amount also comes back as text, like the real model
      return (typeof ex.value === "number" ? { ...ex, value: String(ex.value) } : ex) as T;
    },
  });

  it("an extra item priced as text is read back in rupees, never ₹NaN", async () => {
    const llm = stringy("capex_extra", "50000", "Embroidery machine");
    const { state } = await until(llm, "capex_extra");
    const r = await handleAnswer(llm, state, "embroidery machine 50000", bench);
    expect(r.kind).toBe("readback");
    expect(r.text.en).toContain("₹50,000");
    expect(r.text.en).not.toContain("NaN");
    await handleAnswer(llm, state, "yes", bench);
    expect(state.extraItems).toEqual([{ name: "Embroidery Machine", amount: 50000 }]);
  });

  it("'₹44,000' and '3 hazaar' style strings become the number she said", async () => {
    const llm = stringy("capex.overlock_machine", "₹44,000");
    const { state } = await until(llm, "capex.overlock_machine");
    const r = await handleAnswer(llm, state, "do overlock, chavalis hazaar", bench);
    expect(r.kind).toBe("readback");
    expect(r.text.en).toContain("₹44,000");
    const rent = stringy("monthly_rent", "3000");
    const s2 = (await until(rent, "monthly_rent")).state;
    const r2 = await handleAnswer(rent, s2, "teen hazaar kiraya", bench);
    expect(r2.text.en).toContain("₹3,000");
  });

  it("a number-as-text the founder never said is still not trusted", async () => {
    const llm = stringy("monthly_rent", "99999");
    const { state } = await until(llm, "monthly_rent");
    const r = await handleAnswer(llm, state, "teen hazaar kiraya", bench);
    expect(r.text.en).not.toContain("99,999");
  });
});
