/**
 * Mock-LLM handlers for the interview. Extraction first checks the fixture file
 * data/fixtures/llm/interview_extract.json (for phrasings rules cannot handle), then the
 * deterministic rule-based extractor.
 */
import fs from "node:fs";
import path from "node:path";
import { registerMock } from "../llm/mock.js";
import { getSettings } from "../settings.js";
import { fieldDef } from "./fields.js";
import { ruleExtract } from "./ruleExtract.js";

type Fixture = { value: string | number | boolean | null; confidence: number; name?: string };
let fixtures: Record<string, Fixture> | null = null;

const key = (field: string, answer: string) => `${field}|${answer.trim().toLowerCase().replace(/\s+/g, " ")}`;

function loadFixtures(): Record<string, Fixture> {
  if (fixtures) return fixtures;
  const file = path.join(getSettings().dataDir, "fixtures", "llm", "interview_extract.json");
  fixtures = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, Fixture>) : {};
  return fixtures;
}

registerMock("interview.extract", (req) => {
  const field = String(req.context.field);
  const answer = String(req.context.answer);
  const fx = loadFixtures()[key(field, answer)];
  if (fx) return fx;
  return ruleExtract(fieldDef(field), answer);
});
