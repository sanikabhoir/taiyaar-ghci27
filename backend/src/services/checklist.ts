/** Document checklist and "tomorrow" to-do list, built from schemes.yaml (never from the LLM). */
import { getConfig, type SchemeConfig } from "../config/schemes.js";
import type { ProjectInput, ProjectResult } from "../engine/types.js";

interface DocItem {
  id: string;
  hi: string;
  en: string;
  only_special?: boolean;
  only_rural?: boolean;
  /** "small": the training is not compulsory for this project cost; "large": it is. */
  project?: "small" | "large";
}

interface TodoStep {
  id: string;
  when: { scheme?: string; food?: boolean };
  where_hi: string;
  where_en: string;
  carry: string[];
  say_hi: string;
  say_en: string;
}

export interface ChecklistItem {
  id: string;
  hi: string;
  en: string;
  source: string;
}

export interface TodoItem {
  id: string;
  whereHi: string;
  whereEn: string;
  carry: Array<{ id: string; hi: string; en: string }>;
  sayHi: string;
  sayEn: string;
}

const isFood = (input: ProjectInput) => input.businessType === "snacks";

export function buildChecklist(input: ProjectInput, result: ProjectResult, cfg: SchemeConfig = getConfig()): ChecklistItem[] {
  const groups = ["documents.common", `documents.${input.scheme}`, ...(isFood(input) ? ["documents.food_business"] : [])];
  // a category certificate is needed only when a reserved social category is claimed
  // (women are a PMEGP special category too, but that needs no certificate)
  const reserved = input.socialCategory !== "general";
  const items: ChecklistItem[] = [];
  for (const g of groups) {
    for (const d of cfg.v<DocItem[]>(g)) {
      if (d.only_special && !reserved) continue;
      if (d.only_rural && input.area !== "rural") continue;
      if (d.project && d.project !== (result.edpTraining?.required === false ? "small" : "large")) continue;
      items.push({ id: d.id, hi: d.hi, en: d.en, source: cfg.source(g) });
    }
  }
  return items;
}

export function buildTodo(input: ProjectInput, result: ProjectResult, cfg: SchemeConfig = getConfig()): TodoItem[] {
  const docs = new Map(buildChecklist(input, result, cfg).map((d) => [d.id, d]));
  return cfg
    .v<TodoStep[]>("todo_steps")
    .filter((s) => (!s.when.scheme || s.when.scheme === input.scheme) && (s.when.food === undefined || s.when.food === isFood(input)))
    .map((s) => ({
      id: s.id,
      whereHi: s.where_hi,
      whereEn: s.where_en,
      carry: s.carry.filter((c) => docs.has(c)).map((c) => ({ id: c, hi: docs.get(c)!.hi, en: docs.get(c)!.en })),
      sayHi: s.say_hi,
      sayEn: s.say_en,
    }));
}

/** General scheme rules shown with every scheme answer (code, not LLM; marked unverified). */
export function configRules(scheme: "pmegp" | "mudra", cfg: SchemeConfig = getConfig()) {
  const rows =
    scheme === "pmegp"
      ? ["pmegp.min_age", "pmegp.max_project_cost.manufacturing", "pmegp.max_project_cost.service", "pmegp.edp_training.mandatory"]
      : ["mudra.min_age", "mudra.categories.shishu.max_loan", "mudra.categories.kishore.max_loan", "mudra.categories.tarun.max_loan", "mudra.categories.tarun_plus.max_loan"];
  return rows.map((p) => ({ param: p, value: cfg.v<unknown>(p), source: cfg.source(p), page: cfg.checked(p)?.page ?? null, verified: cfg.leaf(p).verified }));
}
