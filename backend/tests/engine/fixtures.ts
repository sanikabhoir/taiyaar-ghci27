import { paramsFromConfig } from "../../src/config/engineParams.js";
import type { EngineParams } from "../../src/engine/params.js";
import { type ProjectInput, type ProjectInputRaw, ProjectInputSchema } from "../../src/engine/types.js";

export const params: EngineParams = paramsFromConfig();

/** Params with zero depreciation/tax for hand-checkable DSCR examples. */
export const simpleParams: EngineParams = {
  ...params,
  ops: { ...params.ops, depreciationRateWdv: 0, taxRate: 0 },
};

export function input(over: Partial<ProjectInputRaw> = {}): ProjectInput {
  return ProjectInputSchema.parse({
    scheme: "pmegp",
    businessType: "snacks",
    sector: "manufacturing",
    activity: "namkeen",
    area: "urban",
    age: 30,
    gender: "male",
    socialCategory: "general",
    capexItems: [{ name: "Machine", amount: 100000 }],
    pricePerUnit: 100,
    rawMaterialPerUnit: 50,
    expectedUnitsPerDay: 10,
    dailyCapacity: 20,
    monthlyRent: 1000,
    monthlyWages: 1000,
    monthlyUtilities: 500,
    monthlyOtherFixed: 0,
    ...over,
  });
}
