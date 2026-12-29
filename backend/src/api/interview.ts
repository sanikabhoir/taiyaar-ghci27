/** The chat way to register a business. Saves to the same profile as the form. */
import { Router } from "express";
import { z } from "zod";
import { founders, interviews, projects } from "../db/repositories.js";
import { handleAnswer, handleSkip, newState, nextField, progressOf, type Reply, startInterview, transcriptIn } from "../interview/flow.js";
import { langOf } from "../lib/auth.js";
import { ah } from "../lib/http.js";
import type { Lang } from "../lib/lang.js";
import { getLLM } from "../llm/index.js";
import { benchLookup } from "../services/bench.js";
import { buildProjectFile } from "../services/projectFile.js";

const Fid = z.object({ fid: z.uuid() });
/** Either her answer, or the "skip this question" button. */
const AnswerSchema = z.union([z.object({ text: z.string().trim().min(1).max(1000) }), z.object({ action: z.literal("skip") })]);

export const router = Router();

const view = (reply: Reply, lang: Lang) => ({ ...reply, text: reply.text[lang] });

router.post(
  "/interview/:fid/start",
  ah(async (req, res) => {
    const { fid } = Fid.parse(req.params);
    const state = (await interviews.get(fid)) ?? newState();
    if (state.version !== 2) Object.assign(state, newState());
    const reply = await startInterview(await getLLM(), state, benchLookup);
    await interviews.save(fid, state);
    res.json({ reply: view(reply, langOf(req)), progress: progressOf(state, benchLookup), done: state.done });
  }),
);

router.post(
  "/interview/:fid/answer",
  ah(async (req, res) => {
    const { fid } = Fid.parse(req.params);
    const body = AnswerSchema.parse(req.body);
    const state = (await interviews.get(fid)) ?? newState();
    const wasDone = state.done;
    const reply = "action" in body ? handleSkip(state, benchLookup) : await handleAnswer(await getLLM(), state, body.text, benchLookup);
    await interviews.save(fid, state);
    let verdict: string | null = null;
    if (state.done && (!wasDone || !(await projects.get(fid)))) verdict = (await buildProjectFile(fid, state)).result.verdict;
    res.json({ reply: view(reply, langOf(req)), progress: progressOf(state, benchLookup), done: state.done, verdict });
  }),
);

router.get(
  "/interview/:fid",
  ah(async (req, res) => {
    const { fid } = Fid.parse(req.params);
    const state = await interviews.get(fid);
    const v2 = state?.version === 2 ? state : null;
    res.json({ transcript: transcriptIn(v2, langOf(req)), done: v2?.done ?? false, pending: v2?.pending ?? null, next: v2 ? nextField(v2, benchLookup) : null });
  }),
);

/**
 * Start over (after she confirms in the app): the one business profile, shared by the chat and the form,
 * is reset together with everything worked out from it (project file, check-ins, practice, quotations).
 */
router.post(
  "/interview/:fid/restart",
  ah(async (req, res) => {
    const { fid } = Fid.parse(req.params);
    await founders.resetBusiness(fid);
    res.json({ restarted: true });
  }),
);
