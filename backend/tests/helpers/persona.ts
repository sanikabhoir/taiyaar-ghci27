/** Test helpers: run a persona's scripted chat, or turn it into the registration form's values. */
import type { Express } from "express";
import request from "supertest";
import { loadPersona } from "../../src/config/data.js";
import { interviews } from "../../src/db/repositories.js";
import { handleAnswer, type InterviewState, newState, type Reply, startInterview } from "../../src/interview/flow.js";
import { nextScriptedAnswer } from "../../src/interview/script.js";
import { getLLM } from "../../src/llm/index.js";
import { benchLookup } from "../../src/services/bench.js";
import { type BusinessForm, formFromState } from "../../src/services/business.js";

/** The form values a persona would type (taken from her finished chat, so both paths must agree). */
export async function personaForm(id: string): Promise<BusinessForm> {
  const p = loadPersona(id);
  const llm = await getLLM();
  const state: InterviewState = newState();
  let reply: Reply = await startInterview(llm, state, benchLookup);
  for (let i = 0; i < 200 && reply.kind !== "done"; i++) {
    const a = nextScriptedAnswer(p.script, state, reply);
    if (a === null) throw new Error(`no answer for ${reply.field}`);
    reply = await handleAnswer(llm, state, a, benchLookup);
  }
  return formFromState(state) as BusinessForm;
}

/** Run a persona's chat through the HTTP API, answering from her script. */
export async function chatViaApi(app: Express, h: Record<string, string>, fid: string, persona: string) {
  const script = loadPersona(persona).script;
  let res = await request(app).post(`/api/interview/${fid}/start`).set(h);
  for (let i = 0; i < 200 && !res.body.done; i++) {
    const state = (await interviews.get(fid))!;
    const answer = nextScriptedAnswer(script, state, { ...res.body.reply, text: { hi: "", en: "" } });
    if (answer === null) throw new Error(`no answer for ${res.body.reply.field}`);
    res = await request(app).post(`/api/interview/${fid}/answer`).set(h).send({ text: answer });
    if (res.status !== 200) throw new Error(`answer failed: ${res.status}`);
  }
  return res;
}
