/** Runs the engine on a completed interview (or a sample persona) and stores the project file. */
import { loadBenchmark, loadPersona } from "../config/data.js";
import { paramsFromConfig } from "../config/engineParams.js";
import { founders, type ProjectFileDoc, projects } from "../db/repositories.js";
import { type ProjectInput, ProjectInputSchema } from "../engine/types.js";
import { evaluateProject, recommendScheme } from "../engine/verdict.js";
import { type InterviewState, profileOf, toProjectInput } from "../interview/flow.js";
import { benchLookup } from "./bench.js";
import { prepareTexts } from "./texts.js";

async function saveFile(founderId: string, given: ProjectInput, profile: ProjectFileDoc["profile"], chooseScheme = false) {
  const bench = loadBenchmark(given.businessType);
  // Taiyaar recommends the scheme unless she chose one herself (the form's advanced option)
  const picked = chooseScheme ? recommendScheme(given, paramsFromConfig(), bench) : null;
  const input = picked ? { ...given, scheme: picked.scheme } : given;
  const result = picked ? picked.result : evaluateProject(input, paramsFromConfig(), bench);
  await founders.setName(founderId, profile.name);
  const file = await projects.save(founderId, {
    input,
    profile,
    result,
    verdict: result.verdict,
    plan: result.verdict === "READY_WITH_SMALLER_LOAN" ? "suggested" : "full",
    schemeChosenBy: chooseScheme ? "taiyaar" : "founder",
  });
  // the texts are written now, in the background, so they are usually ready when she opens a page
  prepareTexts(file, (await founders.get(founderId)).lang);
  return { input, result, profile };
}

/** Her own scheme choice (form, advanced option), if she made one. */
export const ownSchemeChoice = (state: InterviewState): "pmegp" | "mudra" | null => {
  const v = state.values.scheme_choice?.value;
  return v === "pmegp" || v === "mudra" ? v : null;
};

export async function buildProjectFile(founderId: string, state: InterviewState) {
  const own = ownSchemeChoice(state);
  const input = ProjectInputSchema.parse({ ...toProjectInput(state, benchLookup), scheme: own ?? "pmegp" });
  return saveFile(founderId, input, profileOf(state), own === null);
}

/** SAMPLE DATA (tests): give an existing founder the project file of a persona. */
export async function saveSampleFile(founderId: string, personaId: string) {
  const persona = loadPersona(personaId);
  return saveFile(founderId, ProjectInputSchema.parse(persona.project), { name: persona.name, education: "", location: "", existingLoans: false });
}

/** SAMPLE DATA: a founder whose project file comes straight from a persona (tests). */
export async function createSampleFounder(personaId: string, lang: "hi" | "en" = "hi") {
  const persona = loadPersona(personaId);
  const founder = await founders.create(lang, true, persona.name);
  const out = await saveFile(founder._id, ProjectInputSchema.parse(persona.project), {
    name: persona.name,
    education: "",
    location: "",
    existingLoans: false,
  });
  return { founderId: founder._id, ...out };
}
