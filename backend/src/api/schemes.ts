import fs from "node:fs";
import path from "node:path";
import { Router } from "express";
import { z } from "zod";
import { projects } from "../db/repositories.js";
import { langOf } from "../lib/auth.js";
import { ah } from "../lib/http.js";
import { getLLM } from "../llm/index.js";
import { type AskContext, answerQuestion } from "../rag/answer.js";
import { docSchemeOf } from "../rag/context.js";
import type { ProjectFileDoc } from "../db/repositories.js";
import { chosenEvaluation, keyFacts } from "../outputs/facts.js";
import { getEmbedder } from "../rag/embed.js";
import { ensureIngested, hindiTitles, listSources } from "../rag/ingest.js";
import { getStore } from "../rag/store.js";
import { buildChecklist, buildTodo, configRules } from "../services/checklist.js";
import { schemeNotice } from "../services/schemeStatus.js";
import { getSettings } from "../settings.js";

export const router = Router();
const AskSchema = z.object({
  question: z.string().trim().min(3).max(500),
  founderId: z.uuid().optional(),
  /** The last questions and answers in this box (oldest first). */
  history: z.array(z.object({ q: z.string().max(500), a: z.string().max(2000) })).max(10).optional(),
});

/** Her context for a question: saved profile, the scheme on her page, and the box's recent history. */
function askContext(file: ProjectFileDoc | null, history: AskContext["history"]): AskContext | null {
  if (!file) return null;
  const inp = file.input;
  const ev = chosenEvaluation(file); // the plan shown on her page
  const checks = ev.eligibility;
  return {
    profile: { businessType: inp.businessType, area: inp.area, gender: inp.gender, socialCategory: inp.socialCategory, sector: inp.sector },
    recommended: inp.scheme,
    eligible: checks.every((c) => c.passed) ? [inp.scheme] : [],
    mudraCategory: ev.plan.mudraCategory ?? null,
    history: history.slice(-3),
    papers: (() => {
      const list = buildChecklist(file.input, file.result);
      return { hi: list.map((d) => d.hi), en: list.map((d) => d.en) };
    })(),
    figures: (() => {
      const f = keyFacts(file);
      return { projectCost: f.projectCost, ownContribution: f.ownContribution, subsidy: f.subsidy, loan: f.loan, effectiveLoan: f.effectiveLoan, lockInYears: f.subsidyLockInYears, emi: f.emi };
    })(),
  };
}

router.post(
  "/schemes/ask",
  ah(async (req, res) => {
    const { question, founderId, history } = AskSchema.parse(req.body);
    await ensureIngested();
    const file = founderId ? await projects.get(founderId) : null;
    const answer = await answerQuestion(question, {
      llm: await getLLM(),
      embedder: getEmbedder(),
      store: getStore(),
      lang: langOf(req),
      titlesHi: hindiTitles(),
      eligibility: file ? file.result.full.eligibility : null,
      context: askContext(file, history ?? []),
      schemeUrls: Object.fromEntries(listSources().flatMap((d) => (docSchemeOf(d.id) ? [[docSchemeOf(d.id), d.url]] : []))),
    });
    res.json({ ...answer, rules: configRules(file?.input.scheme ?? "pmegp") });
  }),
);

router.get(
  "/schemes/checklist/:fid",
  ah(async (req, res) => {
    const file = await projects.require(z.uuid().parse(req.params.fid));
    res.json({ checklist: buildChecklist(file.input, file.result), todo: buildTodo(file.input, file.result), notice: schemeNotice(file.input) });
  }),
);

router.get(
  "/schemes/sources",
  ah(async (_req, res) => {
    const dir = path.join(getSettings().dataDir, "schemes");
    res.json({
      embedder: getEmbedder().name,
      chunks: await getStore().count(),
      documents: listSources(dir).map((d) => ({ ...d, titleHi: d.title_hi ?? d.title, present: fs.existsSync(path.join(dir, d.file)) })),
    });
  }),
);
