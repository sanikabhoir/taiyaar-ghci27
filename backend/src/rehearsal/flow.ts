/**
 * Bank rehearsal: the officer asks 8 questions (from data/rehearsal/questions.yaml), one at a time; each
 * answer is rated by rules (evaluate.ts) with one tip. The LLM only words the feedback in her language;
 * the text is number-checked and language-checked, with the rule-based tip as the fallback.
 */
import type { ProjectFileDoc } from "../db/repositories.js";
import { type Lang, pick } from "../lib/lang.js";
import { generateChecked } from "../llm/checked.js";
import { registerMock } from "../llm/mock.js";
import type { LLMProvider } from "../llm/types.js";
import { allowedNumbers, keyFacts } from "../outputs/facts.js";
import { type AnswerRating, rateAnswer } from "./evaluate.js";
import { loadQuestions } from "./questions.js";

export type Bi = { hi: string; en: string };

export interface RehearsalTurn extends AnswerRating {
  qid: string;
  question: Bi;
  answer: string;
  feedback: Bi;
}
export interface RehearsalState {
  index: number;
  question: Bi | null;
  turns: RehearsalTurn[];
  done: boolean;
}

export const RATING_TEXT = {
  clear: { hi: "साफ़ जवाब।", en: "Clear answer." },
  needs_detail: { hi: "थोड़ा और बताइए।", en: "Please add a little more detail." },
  risky: { hi: "ध्यान दीजिए, यह जवाब बैंक को खटकेगा।", en: "Careful, this answer will worry the bank." },
} as const;

registerMock("rehearsal.feedback", (req) => String(req.context.template));

const questionAt = (index: number): Bi => {
  const q = loadQuestions()[index];
  return { hi: q.hi, en: q.en };
};

export function startRehearsal(): RehearsalState {
  return { index: 0, question: questionAt(0), turns: [], done: false };
}

const template = (rating: AnswerRating, lang: Lang) => `${RATING_TEXT[rating.rating][lang]} ${rating.tip[lang]}`;

export async function answerRehearsal(llm: LLMProvider, file: ProjectFileDoc, state: RehearsalState, answer: string, lang: Lang): Promise<RehearsalTurn> {
  if (state.done) throw new Error("rehearsal already finished");
  const questions = loadQuestions();
  const q = questions[state.index];
  const rating = rateAnswer(q, answer, keyFacts(file));
  const fb = await generateChecked({
    llm,
    lang,
    request: {
      task: "rehearsal.feedback",
      system:
        "You coach a first-time woman founder after she answered a bank loan officer. The rating and the tip are decided " +
        "already; write them as ONE or TWO warm, simple sentences. Keep the rating's meaning and the tip. Use ONLY numbers " +
        "present in the tip; never calculate.",
      prompt: `Question: ${pick(lang, q.hi, q.en)}\nHer answer: ${answer}\nRating: ${rating.rating}\nTip: ${rating.tip[lang]}`,
      context: { template: template(rating, lang) },
    },
    allowed: allowedNumbers(file),
    fallback: () => template(rating, lang),
    maxAttempts: 2,
  });
  const other: Lang = lang === "hi" ? "en" : "hi";
  const feedback = { [lang]: fb.text, [other]: template(rating, other) } as Bi;
  const turn: RehearsalTurn = { qid: q.id, question: state.question ?? questionAt(state.index), answer, feedback, ...rating };
  state.turns.push(turn);
  state.index += 1;
  state.done = state.index >= questions.length;
  state.question = state.done ? null : questionAt(state.index);
  return turn;
}

export function summarize(state: RehearsalState | null) {
  if (!state) return null;
  const count = (r: string) => state.turns.filter((t) => t.rating === r).length;
  const weak = state.turns.filter((t) => t.rating !== "clear");
  return {
    answered: state.turns.length,
    total: loadQuestions().length,
    clear: count("clear"),
    needsDetail: count("needs_detail"),
    risky: count("risky"),
    tips: { hi: weak.map((t) => t.tip.hi), en: weak.map((t) => t.tip.en) },
    tipsEn: weak.map((t) => `${t.qid}: ${t.rating === "risky" ? "risky answer" : "needs more detail"}`),
  };
}
