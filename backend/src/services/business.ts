/**
 * The business profile, shared by the registration FORM and the CHAT interview. Both write the same
 * interview state (field ids from interview/fields.ts), so she can switch between them at any time,
 * and edit later. When every field is present the project file is (re)built with the finance engine.
 */
import { z } from "zod";
import { BUSINESS_TYPES, type BusinessType } from "../engine/types.js";
import { describeWork } from "../interview/describeWork.js";
import { type InterviewState, isComplete, newState, realItems } from "../interview/flow.js";
import { benchLookup } from "./bench.js";

const money = z.number().finite().nonnegative().max(100_000_000);
const shortText = z.string().trim().max(120);

/** Every field the form can send. In a draft any of them may be missing; on "complete" all are required. */
export const BusinessFormShape = z.object({
  // personal details
  name: shortText.min(1),
  age: z.number().int().min(10).max(90),
  isWoman: z.boolean(),
  socialCategory: z.enum(["general", "sc", "st", "obc", "minority"]),
  education: shortText.optional(),
  // business type
  businessType: z.enum(BUSINESS_TYPES),
  /** Optional (advanced): "I already have a scheme in mind". Otherwise Taiyaar recommends the scheme. */
  schemeChoice: z.enum(["auto", "pmegp", "mudra"]).optional(),
  activity: shortText.optional(),
  // location
  area: z.enum(["rural", "urban"]),
  location: shortText.min(1),
  // machines and equipment
  capex: z.record(z.string().regex(/^[a-z_]+$/), money),
  extraItems: z.array(z.object({ name: shortText.min(1), amount: money.positive() })).max(10),
  // monthly costs
  monthlyRent: money,
  monthlyWages: money,
  monthlyUtilities: money,
  monthlyOtherFixed: money,
  monthlyHouseholdDrawings: money,
  // prices
  pricePerUnit: money.positive(),
  rawMaterialPerUnit: money,
  // expected sales
  dailyCapacity: z.number().finite().positive().max(100_000),
  expectedUnitsPerDay: z.number().finite().nonnegative().max(100_000),
  existingLoans: z.boolean(),
});
export type BusinessForm = z.infer<typeof BusinessFormShape>;

const checkCapexKeys = (f: Partial<BusinessForm>, ctx: z.RefinementCtx) => {
  if (!f.capex || !f.businessType) return;
  const allowed = new Set(benchLookup(f.businessType).standard_capex_items.map((i) => i.id));
  for (const k of Object.keys(f.capex)) if (!allowed.has(k)) ctx.addIssue({ code: "custom", path: ["capex", k], message: "unknown_item" });
};

export const BusinessDraftSchema = BusinessFormShape.partial().superRefine(checkCapexKeys);
export const BusinessCompleteSchema = BusinessFormShape.superRefine((f, ctx) => {
  checkCapexKeys(f, ctx);
  const items = Object.values(f.capex).some((v) => v > 0) || f.extraItems.length > 0;
  if (!items) ctx.addIssue({ code: "custom", path: ["capex"], message: "need_equipment" });
});

const FIELD_MAP: Array<[keyof BusinessForm, string]> = [
  ["name", "name"],
  ["age", "age"],
  ["isWoman", "is_woman"],
  ["socialCategory", "social_category"],
  ["education", "education"],
  ["businessType", "business_type"],
  ["schemeChoice", "scheme_choice"],
  ["activity", "activity"],
  ["area", "area"],
  ["location", "location"],
  ["pricePerUnit", "price_per_unit"],
  ["rawMaterialPerUnit", "raw_material_per_unit"],
  ["dailyCapacity", "daily_capacity"],
  ["expectedUnitsPerDay", "expected_units_per_day"],
  ["monthlyRent", "monthly_rent"],
  ["monthlyWages", "monthly_wages"],
  ["monthlyUtilities", "monthly_utilities"],
  ["monthlyOtherFixed", "monthly_other_fixed"],
  ["monthlyHouseholdDrawings", "monthly_household_drawings"],
  ["existingLoans", "existing_loans"],
];

/** Write form values into the shared interview state (all confirmed). */
export function applyForm(prev: InterviewState | null, form: Partial<BusinessForm>): InterviewState {
  const state: InterviewState = prev ? structuredClone(prev) : newState();
  if (form.businessType && state.values.business_type?.value !== form.businessType) {
    // a different business has different equipment: drop the old type's items
    for (const k of Object.keys(state.values)) if (k.startsWith("capex.")) delete state.values[k];
  }
  for (const [formKey, fieldId] of FIELD_MAP) {
    const v = form[formKey];
    if (v === undefined) continue;
    if (formKey === "activity" && v === "") continue;
    if (formKey === "schemeChoice" && v === "auto") {
      delete state.values[fieldId]; // back to Taiyaar's recommendation
      continue;
    }
    state.values[fieldId] = { value: v as string | number | boolean, confidence: 1, confirmed: true };
  }
  if (form.capex) for (const [id, amount] of Object.entries(form.capex)) state.values[`capex.${id}`] = { value: amount, confidence: 1, confirmed: true };
  if (form.extraItems) {
    state.extraItems = form.extraItems.map((i) => ({ name: i.name, amount: i.amount }));
    state.extraDone = true;
  }
  if (state.values.business_type && !state.values.activity) {
    state.values.activity = { value: String(state.values.business_type.value), confidence: 1, confirmed: true };
  }
  // the chat continues from the first field still missing
  state.pending = null;
  state.current = null;
  state.skipped = (state.skipped ?? []).filter((id) => !state.values[id]?.confirmed);
  state.offer = null;
  state.done = isComplete(state, benchLookup);
  return state;
}

/** Read the shared state back as form values (what the chat collected shows up in the form). */
export function formFromState(state: InterviewState | null): Partial<BusinessForm> {
  if (!state) return {};
  const out: Record<string, unknown> = {};
  for (const [formKey, fieldId] of FIELD_MAP) {
    const v = state.values[fieldId];
    if (v?.confirmed) out[formKey] = v.value;
  }
  // earlier versions stored her whole chat message as the description of the work
  const work = String(out.activity ?? "");
  if (work.length > 20 && out.businessType && state.transcript.some((m) => m.role === "founder" && m.text.trim().startsWith(work)))
    out.activity = describeWork(work, out.businessType as BusinessType);
  const bt = state.values.business_type?.value as BusinessType | undefined;
  if (bt) {
    const capex: Record<string, number> = {};
    for (const item of benchLookup(bt).standard_capex_items) {
      const v = state.values[`capex.${item.id}`];
      if (v?.confirmed) capex[item.id] = Number(v.value);
    }
    out.capex = capex;
  }
  if (state.extraDone || state.extraItems.length) out.extraItems = realItems(state);
  return out as Partial<BusinessForm>;
}

/** Equipment list per business type, with labels in both languages (for the form). */
export function catalog() {
  return Object.fromEntries(
    BUSINESS_TYPES.map((t) => {
      const b = benchLookup(t);
      return [t, { unit: b.unit_label, units: b.unit_plural ?? b.unit_label, items: b.standard_capex_items.map((i) => ({ id: i.id, hi: i.hi, en: i.en })) }];
    }),
  );
}
