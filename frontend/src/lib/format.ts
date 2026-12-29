/** Display formatting only: the numbers themselves come from the engine. Digits stay Latin (0-9) in both languages. */
export const inr = (rupees: number) => (rupees < 0 ? "-₹" : "₹") + Math.abs(Math.round(rupees)).toLocaleString("en-IN");
export const inrP = (paise: number) => inr(paise / 100);
/** "2026-12-29" as "29 December 2026" or "29 दिसंबर 2026"; anything else is shown as it is. */
export const day = (iso: string, lang: "hi" | "en") =>
  /^\d{4}-\d{2}-\d{2}$/.test(iso) && !Number.isNaN(Date.parse(iso))
    ? new Date(`${iso}T00:00:00Z`).toLocaleDateString(lang === "hi" ? "hi-IN" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC", numberingSystem: "latn" })
    : iso;
export const num = (n: number) => n.toLocaleString("en-IN");
