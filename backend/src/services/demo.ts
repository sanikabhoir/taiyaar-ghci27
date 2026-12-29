/**
 * "Try the demo": every visitor gets their own copy of one FICTIONAL founder, Sunita, already filled in, so
 * nobody has to sign up or type. Her figures come from the same engine as everyone's. The account is marked
 * as a sample (the PDFs say so), has no login or password, and is deleted after a day.
 */
import { checkins, founders, interviews, projects, quotations, rehearsals, type UserDoc, users } from "../db/repositories.js";
import { evaluateAndDescribe, simulatedWeek, type StoredCheckin } from "../checkins/service.js";
import type { WeekInput } from "../engine/checkin.js";
import type { Lang } from "../lib/lang.js";
import { compareQuotation } from "../quotation/compare.js";
import { samplesFor } from "../quotation/samples.js";
import { answerRehearsal, startRehearsal } from "../rehearsal/flow.js";
import { applyForm, type BusinessForm } from "./business.js";
import { buildProjectFile } from "./projectFile.js";

const KEEP_MS = 24 * 60 * 60_000;
const DEMO_WEEKS = 4;

/** What she typed herself, in the language of the visitor. */
const WORDS = {
  en: { name: "Sunita", location: "Nashik", activity: "namkeen making", education: "12th pass" },
  hi: { name: "सुनीता", location: "नासिक", activity: "नमकीन बनाना", education: "बारहवीं पास" },
} as const;

/** The same made-up business as in the demo video. */
const BUSINESS = {
  age: 28,
  isWoman: true,
  socialCategory: "general",
  businessType: "snacks",
  area: "urban",
  capex: { fryer: 25000, packing_machine: 40000, utensils: 15000 },
  extraItems: [],
  monthlyRent: 4000,
  monthlyWages: 6000,
  monthlyUtilities: 1500,
  monthlyOtherFixed: 500,
  monthlyHouseholdDrawings: 6000,
  pricePerUnit: 40,
  rawMaterialPerUnit: 22,
  dailyCapacity: 150,
  expectedUnitsPerDay: 80,
  existingLoans: false,
} satisfies Partial<BusinessForm>;

/** Her first answers in the interview practice; the visitor goes on from the next question. */
const ANSWERS: Array<Record<Lang, string>> = [
  {
    en: "I will make snacks at home and sell the packets to nearby shops and to customers in my area.",
    hi: "मैं घर पर नमकीन बनाऊँगी और उसके पैकेट पास की दुकानों और मोहल्ले के ग्राहकों को बेचूँगी।",
  },
  { en: "I need a loan for the machines and the raw material.", hi: "मुझे मशीन और कच्चे माल के लिए लोन चाहिए।" },
];

export async function createDemo(lang: Lang): Promise<UserDoc> {
  const founder = await founders.create(lang, true, WORDS[lang].name);
  const fid = founder._id;
  try {
    const state = applyForm(null, { ...BUSINESS, ...WORDS[lang] });
    await interviews.save(fid, state);
    await buildProjectFile(fid, state);
    const file = await projects.require(fid);

    const weeks: WeekInput[] = [];
    let previous: StoredCheckin | null = null;
    for (let w = 1; w <= DEMO_WEEKS; w++) {
      weeks.push(simulatedWeek(file, w));
      previous = await evaluateAndDescribe(null, file, weeks, w, lang, previous);
      await checkins.upsert(fid, w, true, previous as unknown as Record<string, unknown>);
    }

    const sample = samplesFor(file.input.capexItems).find((s) => s.id === "higher")!;
    await quotations.add(fid, sample.extraction, compareQuotation(file.input.capexItems, sample.extraction), true);

    const practice = startRehearsal();
    for (const a of ANSWERS) (await answerRehearsal(null, file, practice, a[lang], lang)).answerIn = a;
    await rehearsals.save(fid, practice);
    return await users.create({ passwordHash: "none", lang, founderId: fid }); // no password can match "none"
  } catch (err) {
    await founders.deleteAll(fid);
    throw err;
  }
}

/** The visitor changed the language: the made-up name and place change with it (a real founder's own words never do). */
export async function translateDemo(founderId: string, lang: Lang): Promise<void> {
  const state = await interviews.get(founderId);
  if (!state) return;
  const w = WORDS[lang];
  const other = WORDS[lang === "hi" ? "en" : "hi"];
  // only words that are still ours: whatever the visitor typed over them stays
  for (const [id, now, before] of [["name", w.name, other.name], ["location", w.location, other.location], ["activity", w.activity, other.activity], ["education", w.education, other.education]] as const)
    if (state.values[id]?.value === before) state.values[id].value = now;
  await interviews.save(founderId, state);
  const text = (id: string) => String(state.values[id]?.value ?? "");
  await founders.setName(founderId, text("name"));
  await projects.setProfileWords(founderId, { name: text("name"), location: text("location"), education: text("education") }, text("activity"));
}

/** Demo accounts older than a day, with everything in them. */
export async function removeOldDemos(now = Date.now()): Promise<number> {
  const old = await founders.samplesBefore(new Date(now - KEEP_MS), 50);
  for (const id of old) {
    await users.removeByFounder(id);
    await founders.deleteAll(id);
  }
  return old.length;
}
