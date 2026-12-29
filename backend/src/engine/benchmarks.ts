/** Compares inputs with per-business benchmark ranges. Flags are "please double-check", never blockers. */
import type { Benchmark } from "./params.js";
import type { BenchmarkFlag, ProjectInput } from "./types.js";

const FIELDS: Array<{ key: keyof Benchmark & keyof ProjectInput; en: string; hi: string }> = [
  { key: "pricePerUnit", en: "price per unit", hi: "एक नग का दाम" },
  { key: "rawMaterialPerUnit", en: "raw material cost per unit", hi: "एक नग के कच्चे माल का ख़र्च" },
  { key: "dailyCapacity", en: "daily capacity", hi: "रोज़ की क्षमता" },
  { key: "expectedUnitsPerDay", en: "expected daily sales", hi: "रोज़ की उम्मीद की बिक्री" },
  { key: "monthlyRent", en: "monthly rent", hi: "महीने का किराया" },
];

export function benchmarkFlags(input: ProjectInput, bench: Benchmark | null): BenchmarkFlag[] {
  if (!bench) return [];
  const flags: BenchmarkFlag[] = [];
  for (const f of FIELDS) {
    const range = bench[f.key] as { min: number; max: number };
    const value = input[f.key] as number;
    if (value < range.min || value > range.max) {
      const dir = value > range.max ? "above" : "below";
      flags.push({
        field: f.key,
        value,
        min: range.min,
        max: range.max,
        messageEn: `Your ${f.en} (${value}) is ${dir} the usual range ${range.min}–${range.max}. Please double-check.`,
        messageHi: `आपका ${f.hi} (${value}) आम दायरे ${range.min}–${range.max} से ${dir === "above" ? "ज़्यादा" : "कम"} है। कृपया एक बार फिर जाँच लें।`,
      });
    }
  }
  return flags;
}
