import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Router } from "express";
import { z } from "zod";
import type { Comparison } from "../quotation/types.js";
import { founders, projects, quotations } from "../db/repositories.js";
import { unitWords } from "../config/data.js";
import { growthInRupees } from "../engine/growth.js";
import { langOf } from "../lib/auth.js";
import { ah, HttpError } from "../lib/http.js";
import { handoverBriefPdf } from "../outputs/brief.js";
import { estimateSeconds, wordCount } from "../outputs/explain.js";
import { chosenEvaluation, keyFacts } from "../outputs/facts.js";
import { projectReportPdf } from "../outputs/report.js";
import { rehearsalSummary } from "../rehearsal/summary.js";
import { buildChecklist, buildTodo } from "../services/checklist.js";
import { textNow } from "../services/texts.js";
import { getSettings } from "../settings.js";
import { forSpeech, getSpeech } from "../speech/index.js";

export const router = Router();
const Fid = z.uuid();
const PlanSchema = z.object({ plan: z.enum(["full", "suggested"]) });

async function load(fidRaw: unknown) {
  const fid = Fid.parse(fidRaw);
  const [file, founder] = await Promise.all([projects.require(fid), founders.get(fid)]);
  return { fid, file, founder };
}

router.get(
  "/project/:fid",
  ah(async (req, res) => {
    const { file, founder } = await load(req.params.fid);
    const lang = langOf(req);
    const explanation = textNow(file, lang, "verdict");
    res.json({
      lang,
      verdict: file.verdict,
      plan: file.plan,
      isSample: founder.isSample,
      facts: keyFacts(file),
      explanation: explanation.text,
      explanationFallback: explanation.source === "template",
      result: file.result,
      capexItems: file.input.capexItems,
      // plural ("garments") for counts, singular ("garment") for "one ..."
      unit: unitWords(file.input.businessType).many,
      unitOne: unitWords(file.input.businessType).one,
      rampUp: chosenEvaluation(file).plan.rampUp,
      hasSuggested: file.result.suggested !== null,
    });
  }),
);

router.post(
  "/project/:fid/plan",
  ah(async (req, res) => {
    const { fid, file } = await load(req.params.fid);
    const { plan } = PlanSchema.parse(req.body);
    if (plan === "suggested" && !file.result.suggested) throw new HttpError(409, "no_suggested_plan", "there is no smaller plan for this file");
    await projects.setPlan(fid, plan);
    res.json({ plan });
  }),
);

/** Expected growth for the Growth section: monthly and yearly figures from the engine's chosen plan. */
router.get(
  "/project/:fid/growth",
  ah(async (req, res) => {
    const { file } = await load(req.params.fid);
    res.json(growthInRupees(chosenEvaluation(file).plan, 12));
  }),
);

async function extras(fid: string, lang: "hi" | "en") {
  const q = (await quotations.latest(fid)) as { comparison: Comparison; sample: boolean } | null;
  return { quotation: q ? { comparison: q.comparison, sample: q.sample } : null, rehearsal: await rehearsalSummary(fid, lang) };
}
const pdfName = (base: string, lang: string) => `inline; filename="taiyaar-${base}-${lang}.pdf"`;

router.get(
  "/outputs/:fid/report.pdf",
  ah(async (req, res) => {
    const { file, founder } = await load(req.params.fid);
    const lang = langOf(req);
    const pdf = await projectReportPdf(file, { isSample: founder.isSample, generatedAt: new Date(), lang });
    res.type("application/pdf").setHeader("Content-Disposition", pdfName("project-report", lang)).send(pdf);
  }),
);

router.get(
  "/outputs/:fid/brief.pdf",
  ah(async (req, res) => {
    const { fid, file, founder } = await load(req.params.fid);
    const lang = langOf(req);
    const pdf = await handoverBriefPdf(file, { isSample: founder.isSample, generatedAt: new Date(), lang }, await extras(fid, lang));
    res.type("application/pdf").setHeader("Content-Disposition", pdfName("handover-brief", lang)).send(pdf);
  }),
);

router.get(
  "/outputs/:fid/summary",
  ah(async (req, res) => {
    const { file } = await load(req.params.fid);
    const s = textNow(file, langOf(req), "summary");
    res.json({ text: s.text, lang: langOf(req), words: wordCount(s.text), estSeconds: estimateSeconds(s.text), usedFallback: s.source === "template" });
  }),
);

router.get(
  "/outputs/:fid/summary.wav",
  ah(async (req, res) => {
    const { fid, file } = await load(req.params.fid);
    const lang = langOf(req);
    const s = textNow(file, lang, "summary");
    const speech = getSpeech();
    const key = crypto.createHash("sha256").update(`${speech.name}|${lang}|${s.text}`).digest("hex").slice(0, 16);
    const dir = path.join(getSettings().outputDir, fid);
    const out = path.join(dir, `summary-${key}.wav`);
    if (!fs.existsSync(out)) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(out, await speech.synthesize(forSpeech(s.text), lang));
    }
    res.type("audio/wav").send(fs.readFileSync(out));
  }),
);

router.get(
  "/outputs/:fid/todo",
  ah(async (req, res) => {
    const { file } = await load(req.params.fid);
    res.json({ todo: buildTodo(file.input, file.result), checklist: buildChecklist(file.input, file.result) });
  }),
);
