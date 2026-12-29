import { Router } from "express";
import { z } from "zod";
import { checkins, projects } from "../db/repositories.js";
import { monthOfWeek, planPerDayInWeek, type WeekInput } from "../engine/checkin.js";
import { langOf } from "../lib/auth.js";
import { ah, HttpError } from "../lib/http.js";
import type { Lang } from "../lib/lang.js";
import { getLLM } from "../llm/index.js";
import { unitWords } from "../config/data.js";
import { chosenEvaluation } from "../outputs/facts.js";
import { evaluateAndDescribe, loadDemoSeries, loadFixes, MAX_WEEKS, PROBLEM_IDS, simulatedWeek, type StoredCheckin } from "../checkins/service.js";

export const router = Router();
const Fid = z.uuid();
const EntrySchema = z.object({
  unitsSold: z.number().int().min(0).max(100000),
  daysWorked: z.number().int().min(0).max(7),
  problem: z.string().refine((p) => PROBLEM_IDS().includes(p), "unknown problem"),
});
const SimulateSchema = z.object({ toWeek: z.number().int().min(1).max(12) });

async function list(fid: string) {
  const rows = await checkins.list(fid);
  return rows.map((r) => ({ week: r.week, simulated: r.simulated, ...(r.data as unknown as StoredCheckin) }));
}

/** One week as the app shows it: the note and the fix in her language only. */
const weekView = (w: Awaited<ReturnType<typeof list>>[number], lang: Lang) => ({
  week: w.week,
  simulated: w.simulated,
  input: w.input,
  result: w.result,
  fix: lang === "hi" ? w.fixHi : w.fixEn,
  repeated: w.repeated ?? false,
  message: w.message?.[lang] ?? "",
});

async function add(fid: string, input: WeekInput, simulated: boolean, lang: Lang) {
  const file = await projects.require(fid);
  const rows = (await list(fid)).filter((r) => r.week !== input.week);
  const previous = rows.find((r) => r.week === input.week - 1) ?? null;
  const stored = await evaluateAndDescribe(simulated ? null : await getLLM(), file, [...rows.map((r) => r.input), input], input.week, lang, previous);
  await checkins.upsert(fid, input.week, simulated, stored as unknown as Record<string, unknown>);
  return stored;
}

router.get(
  "/checkins/:fid",
  ah(async (req, res) => {
    const fid = Fid.parse(req.params.fid);
    const file = await projects.require(fid);
    const weeks = await list(fid);
    const next = weeks.length ? Math.max(...weeks.map((w) => w.week)) + 1 : 1;
    const plan = chosenEvaluation(file).plan;
    const units = unitWords(file.input.businessType);
    res.json({
      /** The unit of both the weekly sales and the weekly plan (plan = planned units per day x days worked). */
      unit: units.many[langOf(req)],
      unitOne: units.one[langOf(req)],
      planPerDay: planPerDayInWeek(plan, next),
      /** The month `nextWeek` is in, and the plan once sales have grown (from month 3). */
      planMonth: monthOfWeek(next),
      fullPlanPerDay: plan.unitsPerDay,
      weeks: weeks.map((w) => weekView(w, langOf(req))),
      nextWeek: next,
      maxWeeks: MAX_WEEKS,
      simulateUpTo: loadDemoSeries().length,
      problems: loadFixes().problems.map((p) => ({ id: p.id, label: langOf(req) === "hi" ? p.hi : p.en })),
    });
  }),
);

router.post(
  "/checkins/:fid",
  ah(async (req, res) => {
    const fid = Fid.parse(req.params.fid);
    const body = EntrySchema.parse(req.body);
    const weeks = await list(fid);
    const week = weeks.length ? Math.max(...weeks.map((w) => w.week)) + 1 : 1;
    if (week > MAX_WEEKS) throw new HttpError(409, "finished", "the 90-day check-ins are complete");
    const stored = await add(fid, { week, ...body }, false, langOf(req));
    res.status(201).json(weekView({ week, simulated: false, ...stored }, langOf(req)));
  }),
);

/** SIMULATED time skip: fills the weeks up to `toWeek` with the sample series (demo only). */
router.post(
  "/checkins/:fid/simulate",
  ah(async (req, res) => {
    const fid = Fid.parse(req.params.fid);
    const { toWeek } = SimulateSchema.parse(req.body);
    const file = await projects.require(fid);
    const done = new Set((await list(fid)).map((w) => w.week));
    for (let w = 1; w <= toWeek; w++) if (!done.has(w)) await add(fid, simulatedWeek(file, w), true, langOf(req));
    res.json({ simulated: true, weeks: (await list(fid)).map((w) => weekView(w, langOf(req))) });
  }),
);

router.post(
  "/checkins/:fid/reset",
  ah(async (req, res) => {
    const fid = Fid.parse(req.params.fid);
    await checkins.clear(fid);
    res.json({ reset: true });
  }),
);
