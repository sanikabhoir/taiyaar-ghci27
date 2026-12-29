/** Finance engine public API. Pure: no I/O, no network, no randomness. */

/**
 * Bump when the engine's results change meaning. Stored files with another version are re-evaluated
 * on read (and their cached texts dropped), so no page shows numbers from an older engine.
 */
export const ENGINE_VERSION = "2026-12-18.working-capital-by-cost";
export * from "./benchmarks.js";
export * from "./eligibility.js";
export * from "./finance.js";
export * from "./money.js";
export * from "./numbers.js";
export * from "./params.js";
export * from "./stress.js";
export * from "./types.js";
export * from "./verdict.js";

import type { Benchmark, EngineParams } from "./params.js";
import { type ProjectInputRaw, ProjectInputSchema, type ProjectResult } from "./types.js";
import { evaluateProject } from "./verdict.js";

/** Validate raw input with Zod, then evaluate. */
export function runEngine(raw: ProjectInputRaw, params: EngineParams, bench: Benchmark | null = null): ProjectResult {
  return evaluateProject(ProjectInputSchema.parse(raw), params, bench);
}
export * from "./checkin.js";
export * from "./growth.js";
