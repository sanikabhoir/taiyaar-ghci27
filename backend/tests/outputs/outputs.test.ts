import request from "supertest";
import { extractText, getDocumentProxy } from "unpdf";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { listPersonas, loadBenchmark } from "../../src/config/data.js";
import { paramsFromConfig } from "../../src/config/engineParams.js";
import { getConfig } from "../../src/config/schemes.js";
import type { ProjectFileDoc } from "../../src/db/repositories.js";
import { groupIndian } from "../../src/engine/money.js";
import { engineNumbers } from "../../src/engine/numbers.js";
import { ProjectInputSchema } from "../../src/engine/types.js";
import { evaluateProject } from "../../src/engine/verdict.js";
import { getLLM } from "../../src/llm/index.js";
import { overrideMock } from "../../src/llm/mock.js";
import { buildAllowedSet, numbersIn, validateNumbers } from "../../src/llm/numberValidator.js";
import { handoverBriefPdf } from "../../src/outputs/brief.js";
import { audioSummary, estimateSeconds, explainVerdict, SUMMARY_WORDS, summaryBody, summaryTemplate, wordCount } from "../../src/outputs/explain.js";
import { allowedNumbers, chosenEvaluation, keyFacts } from "../../src/outputs/facts.js";
import { DISCLAIMER, projectReportPdf } from "../../src/outputs/report.js";
import { buildTodo } from "../../src/services/checklist.js";
import { schemeNotice } from "../../src/services/schemeStatus.js";
import { parseWav } from "../../src/speech/wav.js";
import { isPureLanguage } from "../../src/lib/lang.js";
import { signUp } from "../helpers/auth.js";
import { startTestDb, stopTestDb } from "../helpers/db.js";

const GENERATED = new Date("2026-12-18T10:00:00Z");
/** The day of the PDF, and the date of the official guideline named in it. */
const DATE_NUMBERS = [18, 2026, 7, 2023];

function fileFor(personaId: string, plan: "full" | "suggested" = "full"): ProjectFileDoc {
  const persona = listPersonas().find((p) => p.id === personaId)!;
  const input = ProjectInputSchema.parse(persona.project);
  const result = evaluateProject(input, paramsFromConfig(), loadBenchmark(input.businessType));
  return {
    founderId: "test",
    input,
    result,
    profile: { name: persona.name, education: "", location: "", existingLoans: false },
    verdict: result.verdict,
    texts: {}, profileVersion: "t",
    plan: plan === "suggested" && result.suggested ? "suggested" : "full",
  };
}

async function pdfPages(buf: Buffer): Promise<string[]> {
  const doc = await getDocumentProxy(new Uint8Array(buf));
  return (await extractText(doc, { mergePages: false })).text as string[];
}

/** Numbers a PDF may contain: the engine JSON, the scheme config it ran with, and the date. */
function pdfAllowed(file: ProjectFileDoc): number[] {
  const cfgNums = getConfig()
    .leaves()
    .map(([, l]) => l.value)
    .filter((v): v is number => typeof v === "number");
  // the brief also gives the same business as a Mudra loan (engine figures)
  const notice = schemeNotice(file.input);
  const noticeNums = notice ? [notice.mudra?.loan ?? 0, notice.mudra?.emi ?? 0] : [];
  const faqQuestion = file.input.scheme === "mudra" ? [19] : []; // the source of "no subsidy": Mudra FAQ, question 19
  return buildAllowedSet([...noticeNums, ...faqQuestion, ...engineNumbers(file.result), ...engineNumbers({ cfg: cfgNums }), ...cfgNums.map((n) => n * 100), ...numbersIn(file.result.reasons.map((r) => `${r.textEn} ${r.fixEn} ${r.textHi} ${r.fixHi}`).join(" ")), ...DATE_NUMBERS]);
}

const CASES = listPersonas().flatMap((p) => (p.expected_verdict === "READY_WITH_SMALLER_LOAN" ? [[p.id, "full"], [p.id, "suggested"]] : [[p.id, "full"]])) as Array<[string, "full" | "suggested"]>;

describe("PDF project report and handover brief", () => {
  it.each(CASES)("%s (%s plan): report generates, every number in it comes from the engine", async (id, plan) => {
    const file = fileFor(id, plan);
    const pages = await pdfPages(await projectReportPdf(file, { isSample: true, generatedAt: GENERATED, lang: "en" }));
    const text = pages.join("\n");
    expect(pages.length).toBeGreaterThanOrEqual(3);
    for (const section of ["Cost of project", "Means of finance", "Five-year projections", "Debt service coverage", "Break-even", "Stress tests", "Assumptions and sources"])
      expect(text).toContain(section);
    expect(text).toContain("SAMPLE DATA");
    expect(text).not.toContain("¹"); // no broken rupee glyphs
    const v = validateNumbers(text, pdfAllowed(file));
    expect(v.offending, `numbers not from the engine: ${v.offending.join(", ")}`).toEqual([]);
    // the key figures are there, exactly as the engine computed them
    const p = chosenEvaluation(file).plan;
    const f = keyFacts(file);
    expect(text).toContain(`₹${groupIndian(f.loan)}`);
    expect(text).toContain(`₹${groupIndian(f.emi)}`);
    if (p.dscrMin !== null) expect(text).toContain(p.dscrMin.toFixed(2));
    for (const y of p.years) expect(text).toContain(groupIndian(Math.round(y.revenueP / 100)));
  });

  it.each(CASES)("%s (%s plan): brief fits on one page, numbers from the engine", async (id, plan) => {
    const file = fileFor(id, plan);
    const pages = await pdfPages(await handoverBriefPdf(file, { isSample: false, generatedAt: GENERATED, lang: "en" }));
    expect(pages).toHaveLength(1);
    const text = pages[0];
    expect(text).toContain("Handover brief");
    expect(text).not.toContain("SAMPLE DATA");
    expect(text).not.toContain("¹");
    expect(validateNumbers(text, pdfAllowed(file)).offending).toEqual([]);
  });

  it.each(["en", "hi"] as const)("no two lines of a table are printed over each other (%s)", async (lang) => {
    const file = fileFor("sunita");
    for (const buf of [await projectReportPdf(file, { isSample: true, generatedAt: GENERATED, lang }), await handoverBriefPdf(file, { isSample: true, generatedAt: GENERATED, lang })]) {
      const doc = await getDocumentProxy(new Uint8Array(buf));
      for (let n = 1; n <= doc.numPages; n++) {
        const items = ((await (await doc.getPage(n)).getTextContent()).items as Array<{ str: string; transform: number[]; width: number }>).filter((i) => i.str.trim());
        const baselines = [...new Set(items.map((i) => Math.round(i.transform[5] * 10) / 10))].sort((a, b) => b - a);
        const near = (y: number) => items.filter((i) => Math.abs(i.transform[5] - y) < 0.1);
        for (let i = 1; i < baselines.length; i++) {
          const gap = baselines[i - 1] - baselines[i];
          if (gap >= 8 || gap < 1) continue;
          const clash = near(baselines[i - 1]).some((a) => near(baselines[i]).some((b) => a.transform[4] < b.transform[4] + b.width && b.transform[4] < a.transform[4] + a.width));
          expect(clash, `page ${n}: "${near(baselines[i]).map((x) => x.str).join(" ")}"`).toBe(false);
        }
      }
    }
  });

  it("the risk is told by code, word for word, whatever the AI writes", async () => {
    const file = fileFor("sunita");
    overrideMock("verdict.explain", () => `Your plan is ready and you can pay the instalment of ₹${groupIndian(keyFacts(file).emi)}.`);
    try {
      const out = await explainVerdict(await getLLM(), file, "en");
      expect(out.usedFallback).toBe(false);
      expect(out.text).toMatch(/^Sunita, your plan is ready/);
      expect(out.text).toContain(`The risk: ${keyFacts(file).risks[0].textEn.replace(/^If/, "if")}`);
    } finally {
      overrideMock("verdict.explain", null);
    }
  });

  it("the PDFs say the rules are verified and call the rest planning assumptions, never 'not yet verified'", async () => {
    for (const lang of ["en", "hi"] as const)
      for (const persona of ["sunita", "meena"]) {
        const base = fileFor(persona);
        for (const scheme of ["pmegp", "mudra"] as const) {
          const input = { ...base.input, scheme };
          const file = { ...base, input, result: evaluateProject(input, paramsFromConfig(), null) };
          for (const pdf of [await projectReportPdf(file, { isSample: true, generatedAt: GENERATED, lang }), await handoverBriefPdf(file, { isSample: true, generatedAt: GENERATED, lang })]) {
            const text = (await pdfPages(pdf)).join(" ").replace(/\s+/g, " ");
            expect(text).not.toMatch(/not yet verif|\(no\)|verified\?/i);
            if (lang === "en") expect(text).toMatch(/PMEGP and Mudra rules were veri/);
          }
        }
      }
    expect(DISCLAIMER.hi).not.toMatch(/नहीं गए/);
  });

  it("the report names the same short month as the dashboard", async () => {
    const file = fileFor("sunita");
    const month = keyFacts(file).risks[0].textEn.match(/runs short in month (\d+)/)![1];
    const text = (await pdfPages(await projectReportPdf(file, { isSample: true, generatedAt: GENERATED, lang: "en" }))).join(" ");
    expect(text).toContain(`Money runs short in month ${month}`);
  });

  it("a plan that is ready with one risk says so in the brief, like the dashboard", async () => {
    const file = fileFor("sunita");
    expect(keyFacts(file).risks.length).toBeGreaterThan(0);
    const text = (await pdfPages(await handoverBriefPdf(file, { isSample: true, generatedAt: GENERATED, lang: "en" }))).join(" ");
    expect(text).toContain("READY, WITH ONE RISK");
    expect(text).not.toContain("passes all readiness checks");
    expect(text).not.toContain("All readiness checks pass");
  });

  it("the PMEGP brief says where to apply, with Mudra as another option", async () => {
    const text = (await pdfPages(await handoverBriefPdf(fileFor("sunita"), { isSample: false, generatedAt: GENERATED, lang: "en" }))).join(" ").replace(/\s+/g, " ");
    expect(text).toContain("Apply through the official PMEGP portal or your nearest DIC/KVIC office; check the latest status there.");
    expect(text).toContain("Another option is a Mudra loan");
    expect(text).not.toMatch(/cannot be submitted|closed/i);
  });
  it("the brief carries quotation and rehearsal status when present", async () => {
    const file = fileFor("meena", "suggested");
    const pdf = await handoverBriefPdf(
      file,
      { isSample: true, generatedAt: GENERATED, lang: "en" },
      {
        quotation: { sample: true, comparison: { status: "mismatch", matches: [], findings: [{ type: "missing_item", severity: "risk", messageHi: "", messageEn: '"Embroidery machine" is not on the quotation.' }], planTotalP: 0, quoteLinesSumP: 0, printedTotalP: null } },
        rehearsal: { answered: 8, total: 8, clear: 6, needsDetail: 1, risky: 1, tips: ["Explain how you will pay the EMI."] },
      },
    );
    const text = (await pdfPages(pdf)).join(" ");
    expect(text).toContain("[SAMPLE quotation]");
    expect(text).toContain("Embroidery machine");
    expect(text).toContain("6 clear");
    expect(text).toContain("Why the full plan fails");
  });

  it.each(["meena", "sunita", "farah"])("%s: the Hindi report and brief are produced in Hindi, with the same figures", async (id) => {
    const file = fileFor(id, "suggested");
    const report = await projectReportPdf(file, { isSample: true, generatedAt: GENERATED, lang: "hi" });
    const brief = await handoverBriefPdf(file, { isSample: false, generatedAt: GENERATED, lang: "hi" });
    const pages = await pdfPages(report);
    expect(pages.length).toBeGreaterThanOrEqual(3);
    expect(await pdfPages(brief)).toHaveLength(1);
    const text = pages.join("\n");
    expect(text).not.toContain("Cost of project");
    expect(text).not.toContain("Stress tests");
    expect(/[\u0900-\u097F]/.test(text)).toBe(true);
    expect(text).toContain(`₹${groupIndian(keyFacts(file).loan)}`);
    expect(validateNumbers(text, pdfAllowed(file)).offending).toEqual([]);
  });
});

describe("audio summary (60-90 seconds) and verdict explanation", () => {
  afterEach(() => {
    overrideMock("summary.audio", null);
    overrideMock("verdict.explain", null);
  });

  const LANG_CASES = CASES.flatMap(([id, plan]) => [[id, plan, "hi"], [id, plan, "en"]] as Array<[string, "full" | "suggested", "hi" | "en"]>);
  it.each(LANG_CASES)("%s (%s plan, %s): template is 60-90 s of speech, in one language, engine numbers only", (id, plan, lang) => {
    const file = fileFor(id, plan);
    const text = summaryTemplate(keyFacts(file), buildTodo(file.input, file.result).map((t) => (lang === "hi" ? t.whereHi : t.whereEn)), lang);
    expect(wordCount(text)).toBeGreaterThanOrEqual(SUMMARY_WORDS.min);
    expect(wordCount(text)).toBeLessThanOrEqual(SUMMARY_WORDS.max);
    expect(estimateSeconds(text)).toBeGreaterThanOrEqual(55);
    expect(estimateSeconds(text)).toBeLessThanOrEqual(95);
    expect(validateNumbers(text, [...allowedNumbers(file), getConfig().v<number>("verdict_thresholds.min_dscr")]).offending).toEqual([]);
    expect(isPureLanguage(text, lang, [file.profile.name]), text).toBe(true);
  });

  it("the validator blocks a wrong LLM summary and falls back to the engine template", async () => {
    const file = fileFor("meena", "suggested");
    const wrong = "नमस्ते Meena जी। " + "आपका लोन Rs 2,73,519 का है और किस्त Rs 6,321 होगी। ".repeat(15);
    overrideMock("summary.audio", () => wrong);
    const s = await audioSummary(await getLLM(), file, "hi");
    expect(s.usedFallback).toBe(true);
    expect(s.rejected[0].offending).toEqual(expect.arrayContaining([273519, 6321]));
    expect(s.text).toContain(`₹${groupIndian(keyFacts(file).loan)}`);
    expect(s.text).not.toContain("2,73,519");
  });

  it("a summary that is too short or too long is regenerated, then replaced", async () => {
    overrideMock("summary.audio", () => "नमस्ते Meena जी। आपकी फ़ाइल तैयार है।");
    const s = await audioSummary(await getLLM(), fileFor("meena", "suggested"), "hi");
    expect(s.usedFallback).toBe(true);
    expect(s.words).toBeGreaterThanOrEqual(SUMMARY_WORDS.min);
  });

  it("a correct LLM summary is kept", async () => {
    const file = fileFor("sunita");
    // the model writes the body; the greeting with her name is added by code, exactly as she typed it
    const good = summaryBody(keyFacts(file), ["DIC कार्यालय"], "hi").replace("शुभकामनाएँ!", "बहुत शुभकामनाएँ!");
    overrideMock("summary.audio", () => good);
    const s = await audioSummary(await getLLM(), file, "hi");
    expect(s.usedFallback).toBe(false);
    expect(s.text).toContain("बहुत शुभकामनाएँ");
    expect(s.text.startsWith(`नमस्ते ${file.profile.name} जी।`)).toBe(true);
  });

  it("a summary in romanised Hindi is rejected in Hindi mode; an English one in Hindi letters is rejected in English mode", async () => {
    const file = fileFor("sunita");
    const roman = "Namaste Sunita ji. " + "Aapki file taiyaar hai aur bank se baat kijiye. ".repeat(18);
    overrideMock("summary.audio", () => roman);
    const hi = await audioSummary(await getLLM(), file, "hi");
    expect(hi.usedFallback).toBe(true);
    expect(isPureLanguage(hi.text, "hi", ["Sunita"])).toBe(true);
    overrideMock("summary.audio", () => summaryTemplate(keyFacts(file), ["DIC कार्यालय"], "hi"));
    const en = await audioSummary(await getLLM(), file, "en");
    expect(en.usedFallback).toBe(true);
    expect(isPureLanguage(en.text, "en", ["Sunita"])).toBe(true);
  });

  it.each(["meena", "sunita", "farah", "lata", "rekha"].flatMap((id) => [[id, "hi"], [id, "en"]] as Array<[string, "hi" | "en"]>))("verdict explanation for %s (%s) uses only engine numbers", async (id, lang) => {
    const file = fileFor(id, "suggested");
    const out = await explainVerdict(await getLLM(), file, lang);
    expect(out.usedFallback).toBe(false);
    expect(validateNumbers(out.text, allowedNumbers(file)).offending).toEqual([]);
    expect(out.text).toContain(file.profile.name);
    expect(isPureLanguage(out.text, lang, [file.profile.name])).toBe(true);
  });

  it("an invented number in the verdict explanation is blocked", async () => {
    overrideMock("verdict.explain", () => "Meena जी, आपको Rs 9,99,999 का लोन मिल जाएगा।");
    const out = await explainVerdict(await getLLM(), fileFor("meena", "suggested"), "hi");
    expect(out.usedFallback).toBe(true);
    expect(out.text).not.toContain("9,99,999");
  });
});

describe("project + outputs API", () => {
  const app = createApp();
  let fid: string;
  let h: Record<string, string>;
  beforeAll(async () => {
    await startTestDb();
    ({ fid, h } = await signUp(app, { persona: "meena", lang: "hi" }));
  });
  afterAll(stopTestDb);

  it("returns the result with a validated explanation in her language; switching plan clears it", async () => {
    const r = await request(app).get(`/api/project/${fid}`).set(h);
    expect(r.status).toBe(200);
    expect(r.body.verdict).toBe("READY_WITH_SMALLER_LOAN");
    expect(r.body.plan).toBe("suggested");
    expect(r.body.lang).toBe("hi");
    expect(r.body.explanation).toContain("Meena जी");
    expect(isPureLanguage(r.body.explanation, "hi", ["Meena"])).toBe(true);
    await request(app).patch("/api/me").set(h).send({ lang: "en" });
    const en = await request(app).get(`/api/project/${fid}`).set(h);
    expect(isPureLanguage(en.body.explanation, "en", ["Meena"])).toBe(true);
    await request(app).patch("/api/me").set(h).send({ lang: "hi" });
    expect((await request(app).post(`/api/project/${fid}/plan`).set(h).send({ plan: "full" })).body.plan).toBe("full");
    const again = await request(app).get(`/api/project/${fid}`).set(h);
    expect(again.body.plan).toBe("full");
    expect(again.body.facts.loan).toBe(again.body.facts.fullLoan);
    await request(app).post(`/api/project/${fid}/plan`).set(h).send({ plan: "suggested" });
    expect((await request(app).post(`/api/project/${fid}/plan`).set(h).send({ plan: "other" })).status).toBe(400);
  });
  it("refuses a smaller plan when there is none", async () => {
    const sunita = await signUp(app, { persona: "sunita" });
    expect((await request(app).post(`/api/project/${sunita.fid}/plan`).set(sunita.h).send({ plan: "suggested" })).status).toBe(409);
  });
  it("serves the report and the brief as PDFs", async () => {
    for (const f of ["report.pdf", "brief.pdf"]) {
      const r = await request(app).get(`/api/outputs/${fid}/${f}`).set(h).buffer(true).parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => cb(null, Buffer.concat(chunks)));
      });
      expect(r.status).toBe(200);
      expect(r.headers["content-type"]).toContain("application/pdf");
      expect((r.body as Buffer).subarray(0, 5).toString()).toBe("%PDF-");
    }
  });
  it("serves the summary text and audio in her language, and the to-do list", async () => {
    const s = await request(app).get(`/api/outputs/${fid}/summary`).set(h);
    expect(s.body.estSeconds).toBeGreaterThanOrEqual(55);
    expect(s.body.estSeconds).toBeLessThanOrEqual(95);
    expect(s.body.lang).toBe("hi");
    expect(isPureLanguage(s.body.text, "hi", ["Meena"])).toBe(true);
    const wav = await request(app).get(`/api/outputs/${fid}/summary.wav`).set(h).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    expect(wav.headers["content-type"]).toContain("audio/wav");
    expect(parseWav(wav.body as Buffer).sampleRate).toBeGreaterThan(0);
    const todo = await request(app).get(`/api/outputs/${fid}/todo`).set(h);
    expect(todo.body.todo.map((t: { id: string }) => t.id)).toEqual(["quotations", "pmegp_apply", "edp", "udyam"]);
    expect(todo.body.todo[0].whereHi).toBeTruthy();
    expect(todo.body.todo[0].sayHi).toBeTruthy();
    expect(todo.body.todo[0].carry.length).toBeGreaterThan(0);
  });
  it("404 without a project file", async () => {
    const fresh = await signUp(app);
    expect((await request(app).get(`/api/project/${fresh.fid}`).set(fresh.h)).status).toBe(404);
  });
});
