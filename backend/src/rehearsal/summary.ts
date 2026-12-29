import { rehearsals } from "../db/repositories.js";
import type { Lang } from "../lib/lang.js";
import { type RehearsalState, summarize } from "./flow.js";

export async function rehearsalSummary(founderId: string, lang: Lang) {
  const s = await rehearsals.get<RehearsalState>(founderId);
  const sum = summarize(s);
  return sum ? { ...sum, tips: sum.tips[lang] } : null;
}
