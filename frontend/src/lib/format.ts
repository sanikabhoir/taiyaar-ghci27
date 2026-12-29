/** Display formatting only: the numbers themselves come from the engine. Digits stay Latin (0-9) in both languages. */
export const inr = (rupees: number) => (rupees < 0 ? "-₹" : "₹") + Math.abs(Math.round(rupees)).toLocaleString("en-IN");
export const inrP = (paise: number) => inr(paise / 100);
export const num = (n: number) => n.toLocaleString("en-IN");
