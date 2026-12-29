import { type BenchmarkFile, loadBenchmarkFile } from "../config/data.js";
import type { BusinessType } from "../engine/types.js";

const cache = new Map<BusinessType, BenchmarkFile>();
export const benchLookup = (t: BusinessType): BenchmarkFile => {
  if (!cache.has(t)) cache.set(t, loadBenchmarkFile(t));
  return cache.get(t)!;
};
