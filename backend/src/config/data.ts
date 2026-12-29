/** Loads benchmark and persona YAML files from data/ (I/O lives here, not in the engine). */
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import type { Benchmark } from "../engine/params.js";
import type { BusinessType } from "../engine/types.js";
import { getSettings } from "../settings.js";

export interface BenchmarkFile {
  business_type: string;
  sector: "manufacturing" | "service";
  /** One unit of work (singular): "garment" / "कपड़ा". */
  unit_label: { en: string; hi: string };
  /** Plural: "garments" / "कपड़े". */
  unit_plural: { en: string; hi: string };
  price_per_unit: { min: number; max: number };
  raw_material_per_unit: { min: number; max: number };
  daily_capacity: { min: number; max: number };
  expected_units_per_day: { min: number; max: number };
  monthly_rent: { min: number; max: number };
  standard_capex_items: Array<{ id: string; en: string; hi: string; kind: string; aliases?: string[] }>;
}

const readYaml = <T>(file: string): T => YAML.parse(fs.readFileSync(file, "utf8")) as T;

export function loadBenchmarkFile(type: BusinessType, dataDir = getSettings().dataDir): BenchmarkFile {
  return readYaml<BenchmarkFile>(path.join(dataDir, "benchmarks", `${type}.yaml`));
}

export interface UnitWords {
  one: { en: string; hi: string };
  many: { en: string; hi: string };
}

/** The business's unit nouns, singular and plural, in both languages. */
export function unitWords(type: BusinessType, dataDir = getSettings().dataDir): UnitWords {
  const b = loadBenchmarkFile(type, dataDir);
  return { one: b.unit_label, many: b.unit_plural ?? b.unit_label };
}

/** "1 garment", "1.5 garments", "2 कपड़े": the right noun for a count. */
export const unitFor = (u: UnitWords, n: number, lang: "hi" | "en") => (n === 1 ? u.one[lang] : u.many[lang]);

export function loadBenchmark(type: BusinessType, dataDir = getSettings().dataDir): Benchmark {
  const b = loadBenchmarkFile(type, dataDir);
  return {
    businessType: b.business_type,
    unitLabelEn: b.unit_label.en,
    unitLabelHi: b.unit_label.hi,
    pricePerUnit: b.price_per_unit,
    rawMaterialPerUnit: b.raw_material_per_unit,
    dailyCapacity: b.daily_capacity,
    expectedUnitsPerDay: b.expected_units_per_day,
    monthlyRent: b.monthly_rent,
  };
}

export interface PersonaFile {
  id: string;
  name: string;
  summary: string;
  expected_verdict: "READY" | "READY_WITH_SMALLER_LOAN" | "NOT_YET";
  project: Record<string, unknown>;
  script: Array<{ field: string; answer: string; confirm?: string[] }>;
  checkin_series?: Array<{ week: number; units: number; problem?: string }>;
  rehearsal_answers?: string[];
}

export function loadPersona(id: string, dataDir = getSettings().dataDir): PersonaFile {
  return readYaml<PersonaFile>(path.join(dataDir, "personas", `${id}.yaml`));
}

export function listPersonas(dataDir = getSettings().dataDir): PersonaFile[] {
  return fs
    .readdirSync(path.join(dataDir, "personas"))
    .filter((f) => f.endsWith(".yaml"))
    .sort()
    .map((f) => readYaml<PersonaFile>(path.join(dataDir, "personas", f)));
}
