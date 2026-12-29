/** Picks the next scripted persona answer for a reply (tests + the demo "auto-answer" button, labelled Simulated). */
import type { InterviewState, Reply } from "./flow.js";

export interface ScriptEntry {
  field: string;
  answer: string;
}

export function nextScriptedAnswer(script: ScriptEntry[], state: InterviewState, reply: Reply): string | null {
  if (reply.expects === "none" || !reply.field) return null;
  if (reply.expects === "yesno") return "haan";
  const entries = script.filter((e) => e.field === reply.field);
  if (!entries.length) return null;
  const idx = reply.field === "capex_extra" ? state.extraItems.length : 0;
  return entries[Math.min(idx, entries.length - 1)].answer;
}
