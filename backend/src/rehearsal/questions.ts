import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { getSettings } from "../settings.js";

export type FactKey = "loan" | "emi" | "ownContribution" | "unitsPerDay" | "projectCost";
export interface RehearsalQuestion {
  id: string;
  hi: string;
  en: string;
  min_words: number;
  expect_numbers?: FactKey[];
  expect_any?: string[];
  risky_any?: string[];
  tip_clear_hi: string;
  tip_detail_hi: string;
  tip_risky_hi: string;
  tip_clear_en: string;
  tip_detail_en: string;
  tip_risky_en: string;
}

let cache: RehearsalQuestion[] | null = null;
export function loadQuestions(): RehearsalQuestion[] {
  if (!cache) {
    const file = path.join(getSettings().dataDir, "rehearsal", "questions.yaml");
    cache = (YAML.parse(fs.readFileSync(file, "utf8")) as { questions: RehearsalQuestion[] }).questions;
  }
  return cache;
}
