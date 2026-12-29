import type { StringKey } from "./i18n";

export const VERDICT_KEY: Record<string, StringKey> = {
  READY: "verdict.READY",
  READY_WITH_SMALLER_LOAN: "verdict.READY_WITH_SMALLER_LOAN",
  NOT_YET: "verdict.NOT_YET",
};
export const verdictKind = (v: string) => (v === "READY" ? "ok" : v === "NOT_YET" ? "risk" : "warn");

/** The headline: "Ready, with one risk" when a READY plan has a risk, so headline and stress tests never disagree. */
export const verdictHeadline = (v: string, risks: unknown[]): StringKey => (v === "READY" && risks.length ? "verdict.READY_WITH_RISK" : VERDICT_KEY[v]);
export const headlineKind = (v: string, risks: unknown[]) => (v === "READY" && risks.length ? "warn" : verdictKind(v));

/** "1 garment" / "1.5 garments": the right noun for a count. */
export const unitFor = (p: { unit: { hi: string; en: string }; unitOne: { hi: string; en: string } }, n: number, lang: "hi" | "en") => (n === 1 ? p.unitOne : p.unit)[lang];
