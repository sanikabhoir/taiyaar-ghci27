/** Interview practice: the bank loan-officer rehearsal. */
import { Router } from "express";
import { z } from "zod";
import { projects, rehearsals } from "../db/repositories.js";
import { langOf } from "../lib/auth.js";
import { ah, HttpError } from "../lib/http.js";
import type { Lang } from "../lib/lang.js";
import { getLLM } from "../llm/index.js";
import { answerRehearsal, type RehearsalState, startRehearsal, summarize } from "../rehearsal/flow.js";
import { loadQuestions } from "../rehearsal/questions.js";

export const router = Router();
const Fid = z.uuid();
const AnswerSchema = z.object({ text: z.string().trim().min(1).max(1000) });

/** The state in one language (her answers are shown as she wrote them). */
function view(s: RehearsalState | null, lang: Lang) {
  const total = loadQuestions().length;
  if (!s) return { state: null, summary: null, total };
  const sum = summarize(s)!;
  return {
    state: {
      index: s.index,
      done: s.done,
      question: s.question ? s.question[lang] : null,
      turns: s.turns.map((t) => ({ qid: t.qid, question: t.question[lang], answer: t.answerIn?.[lang] ?? t.answer, rating: t.rating, feedback: t.feedback[lang], tip: t.tip[lang] })),
    },
    summary: { answered: sum.answered, total: sum.total, clear: sum.clear, needsDetail: sum.needsDetail, risky: sum.risky, tips: sum.tips[lang] },
    total,
  };
}

router.post(
  "/rehearsal/:fid/start",
  ah(async (req, res) => {
    const fid = Fid.parse(req.params.fid);
    await projects.require(fid);
    const existing = await rehearsals.get<RehearsalState>(fid);
    const state = existing && !existing.done && existing.question ? existing : startRehearsal();
    await rehearsals.save(fid, state);
    res.json(view(state, langOf(req)));
  }),
);

router.post(
  "/rehearsal/:fid/answer",
  ah(async (req, res) => {
    const fid = Fid.parse(req.params.fid);
    const { text } = AnswerSchema.parse(req.body);
    const file = await projects.require(fid);
    const state = await rehearsals.get<RehearsalState>(fid);
    if (!state) throw new HttpError(409, "not_started", "start the rehearsal first");
    if (state.done) throw new HttpError(409, "finished", "the rehearsal is finished; restart to practise again");
    await answerRehearsal(await getLLM(), file, state, text, langOf(req));
    await rehearsals.save(fid, state);
    res.json(view(state, langOf(req)));
  }),
);

router.post(
  "/rehearsal/:fid/restart",
  ah(async (req, res) => {
    const fid = Fid.parse(req.params.fid);
    await rehearsals.remove(fid);
    res.json({ restarted: true });
  }),
);

router.get(
  "/rehearsal/:fid",
  ah(async (req, res) => {
    res.json(view(await rehearsals.get<RehearsalState>(Fid.parse(req.params.fid)), langOf(req)));
  }),
);
