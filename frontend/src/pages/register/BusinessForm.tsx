/**
 * Registration form, in sections: personal details, business type, location, machines and equipment,
 * monthly costs, prices, expected sales. Validated here (and again on the server). "Save for later"
 * keeps a draft; the chat continues from whatever is still missing.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button, Card, Field, inputClass, LoadError, Loading, Notice, YesNo } from "../../components/ui";
import { api, ApiError } from "../../lib/api";
import { type StringKey, useI18n } from "../../lib/i18n";
import { useSession } from "../../lib/session";
import type { Bi } from "../../lib/types";
import { selectOnFocus } from "../../lib/selectOnFocus";
import { useLoad } from "../../lib/useLoad";

type Catalog = Record<string, { unit: Bi; units?: Bi; items: Array<{ id: string; hi: string; en: string }> }>;
interface BusinessData {
  values: Record<string, unknown>;
  registered: boolean;
  complete: boolean;
  catalog: Catalog;
}

const NUMBER_FIELDS = [
  "age",
  "monthlyRent",
  "monthlyWages",
  "monthlyUtilities",
  "monthlyOtherFixed",
  "monthlyHouseholdDrawings",
  "pricePerUnit",
  "rawMaterialPerUnit",
  "dailyCapacity",
  "expectedUnitsPerDay",
] as const;
type NumField = (typeof NUMBER_FIELDS)[number];

interface FormState {
  name: string;
  age: string;
  isWoman?: boolean;
  socialCategory: string;
  education: string;
  businessType: string;
  schemeChoice: string;
  activity: string;
  area: string;
  location: string;
  capex: Record<string, string>;
  extraItems: Array<{ name: string; amount: string }>;
  monthlyRent: string;
  monthlyWages: string;
  monthlyUtilities: string;
  monthlyOtherFixed: string;
  monthlyHouseholdDrawings: string;
  pricePerUnit: string;
  rawMaterialPerUnit: string;
  dailyCapacity: string;
  expectedUnitsPerDay: string;
  existingLoans?: boolean;
}

const toStr = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const parseNum = (s: string): number | null => {
  const c = s.replace(/[,\s₹]/g, "");
  if (!c) return null;
  const n = Number(c);
  return Number.isFinite(n) ? n : NaN;
};

function fromApi(v: Record<string, unknown>): FormState {
  const capex: Record<string, string> = {};
  for (const [k, a] of Object.entries((v.capex as Record<string, number>) ?? {})) capex[k] = toStr(a);
  return {
    name: toStr(v.name),
    age: toStr(v.age),
    isWoman: v.isWoman as boolean | undefined,
    socialCategory: toStr(v.socialCategory),
    education: toStr(v.education),
    businessType: toStr(v.businessType),
    schemeChoice: toStr(v.schemeChoice) || "auto",
    activity: toStr(v.activity) === toStr(v.businessType) ? "" : toStr(v.activity),
    area: toStr(v.area),
    location: toStr(v.location),
    capex,
    extraItems: ((v.extraItems as Array<{ name: string; amount: number }>) ?? []).map((i) => ({ name: i.name, amount: toStr(i.amount) })),
    ...(Object.fromEntries(NUMBER_FIELDS.filter((k) => k !== "age").map((k) => [k, toStr(v[k])])) as Record<Exclude<NumField, "age">, string>),
    existingLoans: v.existingLoans as boolean | undefined,
  };
}

export function BusinessForm() {
  const { t, pick } = useI18n();
  const { fid, refresh } = useSession();
  const navigate = useNavigate();
  const { data, error, reload } = useLoad<BusinessData>(`/api/business/${fid}`, { sameInAllLanguages: true, fresh: true });
  const [f, setF] = useState<FormState | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<"" | "saving" | "saved" | "failed">("");
  // "?focus=age": the chat sent her here to fill one answer; go straight to that input
  const [params] = useSearchParams();
  const focusField = params.get("focus");
  const focused = useRef(false);

  // Fill the form from the server until she edits anything: a later (duplicate or slower) load must never
  // wipe what she has already typed.
  const edited = useRef(false);
  useEffect(() => {
    if (data && !edited.current) setF(fromApi(data.values));
  }, [data]);

  useEffect(() => {
    if (!f || !focusField || focused.current) return;
    focused.current = true;
    let id = `f-${focusField}`;
    if (focusField === "extraItems") {
      if (!f.extraItems.length) setF((p) => (p ? { ...p, extraItems: [{ name: "", amount: "" }] } : p));
      id = "f-extra.0.name";
    }
    requestAnimationFrame(() => {
      const el = document.getElementById(id);
      el?.scrollIntoView?.({ block: "center" });
      el?.focus({ preventScroll: true });
    });
  }, [f, focusField]);

  const items = useMemo(() => (data && f?.businessType ? (data.catalog[f.businessType]?.items ?? []) : []), [data, f?.businessType]);
  if (error) return <LoadError onRetry={reload} />;
  if (!data || !f) return <Loading />;

  const cat = f.businessType ? data.catalog[f.businessType] : null;
  const unit = cat ? pick(cat.unit.hi, cat.unit.en) : t("form.unit");
  const units = cat ? pick((cat.units ?? cat.unit).hi, (cat.units ?? cat.unit).en) : t("form.units");
  const Units = units.charAt(0).toUpperCase() + units.slice(1);
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => {
    edited.current = true;
    setF((p) => (p ? { ...p, [k]: v } : p));
    setStatus((s) => (s === "saved" ? "" : s)); // "Saved" disappears once she edits again
  };
  const focusLater = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.focus());

  /** Values for the API; `strict` also reports what is missing. */
  const collect = (strict: boolean) => {
    const errs: Record<string, string> = {};
    const out: Record<string, unknown> = {};
    const need = (k: string, ok: boolean, msg: StringKey = "form.errRequired") => {
      if (!ok && strict) errs[k] = t(msg);
    };
    if (f.name.trim()) out.name = f.name.trim();
    need("name", Boolean(f.name.trim()));
    for (const k of NUMBER_FIELDS) {
      const n = parseNum(f[k]);
      if (n === null) need(k, false);
      else if (Number.isNaN(n) || n < 0) errs[k] = t("form.errNumber");
      else out[k] = n;
    }
    if (typeof out.age === "number" && (out.age < 18 || out.age > 90) && strict) {
      // under 18 is allowed through: the engine explains the age rule; only typos are stopped here
      if (out.age < 10 || out.age > 90) errs.age = t("form.errAge");
    }
    if (typeof out.pricePerUnit === "number" && out.pricePerUnit <= 0) errs.pricePerUnit = t("form.errPositive");
    if (typeof out.dailyCapacity === "number" && out.dailyCapacity <= 0) errs.dailyCapacity = t("form.errPositive");
    for (const k of ["socialCategory", "businessType", "area"] as const) {
      if (f[k]) out[k] = f[k];
      need(k, Boolean(f[k]));
    }
    // the engine recommends the scheme; only an explicit choice under "advanced" is sent
    if (f.schemeChoice && f.schemeChoice !== "auto") out.schemeChoice = f.schemeChoice;
    else if (data.values?.schemeChoice) out.schemeChoice = "auto";
    for (const k of ["education", "location"] as const) if (f[k].trim()) out[k] = f[k].trim();
    out.education ??= strict ? "" : undefined;
    if (out.education === undefined) delete out.education;
    need("location", Boolean(f.location.trim()));
    if (f.activity.trim()) out.activity = f.activity.trim();
    for (const k of ["isWoman", "existingLoans"] as const) {
      if (f[k] !== undefined) out[k] = f[k];
      need(k, f[k] !== undefined);
    }
    if (f.businessType) {
      const capex: Record<string, number> = {};
      for (const it of items) {
        const n = parseNum(f.capex[it.id] ?? "");
        if (n === null) continue;
        if (Number.isNaN(n) || n < 0) errs[`capex.${it.id}`] = t("form.errNumber");
        else capex[it.id] = n;
      }
      out.capex = capex;
    }
    const extras = f.extraItems.filter((i) => i.name.trim() || i.amount.trim());
    const cleanExtras: Array<{ name: string; amount: number }> = [];
    extras.forEach((i, idx) => {
      const n = parseNum(i.amount);
      if (!i.name.trim()) errs[`extra.${idx}.name`] = t("form.errRequired");
      if (n === null || Number.isNaN(n) || n <= 0) errs[`extra.${idx}.amount`] = t("form.errPositive");
      else if (i.name.trim()) cleanExtras.push({ name: i.name.trim(), amount: n });
    });
    out.extraItems = cleanExtras;
    if (strict && !Object.values((out.capex as Record<string, number>) ?? {}).some((v) => v > 0) && cleanExtras.length === 0) errs.capex = t("form.errEquipment");
    return { out, errs };
  };

  const save = async (complete: boolean) => {
    const { out, errs } = collect(complete);
    setErrors(errs);
    if (Object.keys(errs).length) {
      setStatus("");
      const first = Object.keys(errs)[0];
      document.getElementById(`f-${first}`)?.focus();
      return;
    }
    setStatus("saving");
    try {
      const r = await api.put<{ registered: boolean }>(`/api/business/${fid}`, { values: out, complete });
      await refresh();
      // first registration: on to the dashboard. Editing later: stay, keep her values, show "Saved".
      if (complete && r.registered && !data.registered) navigate("/");
      else setStatus("saved");
    } catch (err) {
      setStatus("failed");
      if (err instanceof ApiError && err.code === "invalid_input") setErrors({ form: t("form.errServer") });
    }
  };

  const text = (k: "name" | "education" | "location" | "activity", label: StringKey, hint?: StringKey) => (
    <Field id={`f-${k}`} label={t(label)} hint={hint ? t(hint) : undefined} error={errors[k]}>
      <input id={`f-${k}`} className={inputClass} value={f[k]} onChange={(e) => set(k, e.target.value)} aria-invalid={Boolean(errors[k])} />
    </Field>
  );
  const number = (k: NumField, label: string, money = true) => (
    <Field id={`f-${k}`} label={label} error={errors[k]}>
      <div className="flex items-center gap-2">
        {money && <span aria-hidden className="text-lg">₹</span>}
        <input id={`f-${k}`} inputMode="numeric" className={inputClass} {...selectOnFocus} value={f[k]} onChange={(e) => set(k, e.target.value)} aria-invalid={Boolean(errors[k])} />
      </div>
    </Field>
  );
  const select = (k: "socialCategory" | "businessType" | "area", label: StringKey, options: Array<[string, string]>) => (
    <Field id={`f-${k}`} label={t(label)} error={errors[k]}>
      <select id={`f-${k}`} className={inputClass} value={f[k]} onChange={(e) => set(k, e.target.value)} aria-invalid={Boolean(errors[k])}>
        <option value="">{t("form.choose")}</option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </Field>
  );
  const yesNo = (k: "isWoman" | "existingLoans", label: StringKey) => (
    <Field id={`f-${k}`} label={t(label)} error={errors[k]}>
      <div id={`f-${k}`} tabIndex={-1}>
        <YesNo name={t(label)} value={f[k]} onChange={(v) => set(k, v)} yes={t("common.yes")} no={t("common.no")} />
      </div>
    </Field>
  );

  return (
    <form
      className="flex flex-col gap-4 pb-4"
      data-testid="business-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void save(true);
      }}
    >
      {data.registered && <Notice kind="info">{t("form.editing")}</Notice>}
      <Card title={t("form.secPersonal")}>
        <div className="grid gap-4 sm:grid-cols-2">
          {text("name", "form.name")}
          {number("age", t("form.age"), false)}
          {yesNo("isWoman", "form.isWoman")}
          {select("socialCategory", "form.socialCategory", [
            ["general", t("cat.general")],
            ["obc", t("cat.obc")],
            ["sc", t("cat.sc")],
            ["st", t("cat.st")],
            ["minority", t("cat.minority")],
          ])}
          {text("education", "form.education")}
        </div>
      </Card>
      <Card title={t("form.secBusiness")}>
        <div className="grid gap-4 sm:grid-cols-2">
          {select(
            "businessType",
            "form.businessType",
            Object.keys(data.catalog).map((b) => [b, t(`btype.${b}` as StringKey)]),
          )}
          {text("activity", "form.activity", f.businessType ? (`form.activityHint.${f.businessType}` as StringKey) : undefined)}
        </div>
        <p className="mt-3 text-base text-ink/80">{t("form.schemeAuto")}</p>
        <details className="mt-2" open={f.schemeChoice !== "auto" || undefined}>
          <summary className="min-h-11 cursor-pointer py-2 font-semibold text-brand">{t("form.schemeAdvanced")}</summary>
          <Field id="f-schemeChoice" label={t("form.schemeMine")}>
            <select id="f-schemeChoice" className={inputClass} value={f.schemeChoice} onChange={(e) => set("schemeChoice", e.target.value)}>
              <option value="auto">{t("form.schemeLetTaiyaar")}</option>
              <option value="pmegp">{t("scheme.pmegp")}</option>
              <option value="mudra">{t("scheme.mudra")}</option>
            </select>
          </Field>
        </details>
      </Card>
      <Card title={t("form.secLocation")}>
        <div className="grid gap-4 sm:grid-cols-2">
          {select("area", "form.area", [
            ["rural", t("area.rural")],
            ["urban", t("area.urban")],
          ])}
          {text("location", "form.location", "form.locationHint")}
        </div>
      </Card>
      <Card title={t("form.secEquipment")}>
        {!f.businessType ? (
          <p>{t("form.pickTypeFirst")}</p>
        ) : (
          <div className="flex flex-col gap-4">
            <p className="text-ink/70">{t("form.equipmentHint")}</p>
            <div className="grid gap-4 sm:grid-cols-2">
              {items.map((it) => (
                <Field key={it.id} id={`f-capex.${it.id}`} label={pick(it.hi, it.en)} error={errors[`capex.${it.id}`]}>
                  <div className="flex items-center gap-2">
                    <span aria-hidden className="text-lg">₹</span>
                    <input
                      id={`f-capex.${it.id}`}
                      inputMode="numeric"
                      {...selectOnFocus}
                      className={inputClass}
                      value={f.capex[it.id] ?? ""}
                      onChange={(e) => set("capex", { ...f.capex, [it.id]: e.target.value })}
                    />
                  </div>
                </Field>
              ))}
            </div>
            <fieldset className="flex flex-col gap-3">
              <legend className="font-semibold">{t("form.extraItems")}</legend>
              {f.extraItems.map((it, i) => (
                <div key={i} className="grid grid-cols-[1fr_8rem_auto] items-end gap-2">
                  <Field id={`f-extra.${i}.name`} label={t("form.itemName")} error={errors[`extra.${i}.name`]}>
                    <input id={`f-extra.${i}.name`} className={inputClass} value={it.name} onChange={(e) => set("extraItems", f.extraItems.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                  </Field>
                  <Field id={`f-extra.${i}.amount`} label={t("form.amount")} error={errors[`extra.${i}.amount`]}>
                    <input id={`f-extra.${i}.amount`} inputMode="numeric" className={inputClass} {...selectOnFocus} value={it.amount} onChange={(e) => set("extraItems", f.extraItems.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
                  </Field>
                  <Button variant="secondary" aria-label={t("form.removeItem")} onClick={() => set("extraItems", f.extraItems.filter((_, j) => j !== i))}>
                    ✕
                  </Button>
                </div>
              ))}
              <Button
                variant="secondary"
                onClick={() => {
                  set("extraItems", [...f.extraItems, { name: "", amount: "" }]);
                  focusLater(`f-extra.${f.extraItems.length}.name`); // the cursor goes to the new row
                }}
              >
                {t("form.addItem")}
              </Button>
            </fieldset>
            {errors.capex && (
              <p id="f-capex" tabIndex={-1} className="font-semibold text-risk" role="alert">
                {errors.capex}
              </p>
            )}
          </div>
        )}
      </Card>
      <Card title={t("form.secCosts")}>
        <div className="grid gap-4 sm:grid-cols-2">
          {number("monthlyRent", t("form.monthlyRent"))}
          {number("monthlyWages", t("form.monthlyWages"))}
          {number("monthlyUtilities", t("form.monthlyUtilities"))}
          {number("monthlyOtherFixed", t("form.monthlyOtherFixed"))}
          {number("monthlyHouseholdDrawings", t("form.monthlyHouseholdDrawings"))}
        </div>
      </Card>
      <Card title={t("form.secPrices")}>
        <div className="grid gap-4 sm:grid-cols-2">
          {number("pricePerUnit", t("form.pricePerUnit", { unit }))}
          {number("rawMaterialPerUnit", t("form.rawMaterialPerUnit", { unit }))}
        </div>
      </Card>
      <Card title={t("form.secSales")}>
        <div className="grid gap-4 sm:grid-cols-2">
          {number("dailyCapacity", t("form.dailyCapacity", { units }), false)}
          {number("expectedUnitsPerDay", t("form.expectedUnitsPerDay", { units: Units }), false)}
          {yesNo("existingLoans", "form.existingLoans")}
        </div>
      </Card>
      {Object.keys(errors).length > 0 && <Notice kind="risk">{errors.form ?? t("form.fixErrors")}</Notice>}
      {status === "failed" && !errors.form && <Notice kind="risk">{t("common.loadFailed")}</Notice>}
      <div className="sticky bottom-0 z-10 -mx-3 flex flex-col gap-2 border-t-2 border-ink/10 bg-paper/95 px-3 py-3 sm:flex-row sm:items-center" data-testid="form-submit-bar">
        {status === "saved" && (
          <p role="status" data-testid="form-saved" className="rounded-xl bg-ok/10 px-3 py-2 text-lg font-bold text-ok">
            {`✓ ${t(data.registered ? "form.savedShort" : "form.saved")}`}
          </p>
        )}
        <Button type="submit" disabled={status === "saving"} className="flex-1">
          {t("form.submit")}
        </Button>
        <Button variant="secondary" disabled={status === "saving"} onClick={() => void save(false)}>
          {t("form.saveDraft")}
        </Button>
      </div>
    </form>
  );
}
