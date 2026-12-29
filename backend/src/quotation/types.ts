import { z } from "zod";

/** What the vision model reads off a quotation photo. Amounts are rupees as printed. */
export const QuotationLineSchema = z.object({
  name: z.string().min(1),
  quantity: z.number().nonnegative().nullable(),
  unitPrice: z.number().nonnegative().nullable(),
  amount: z.number().nonnegative(),
});
export const QuotationExtractionSchema = z.object({
  readable: z.boolean(),
  vendorName: z.string().nullable(),
  date: z.string().nullable(),
  lines: z.array(QuotationLineSchema),
  /** The grand total printed on the quotation, if any. */
  printedTotal: z.number().nonnegative().nullable(),
});
export type QuotationLine = z.infer<typeof QuotationLineSchema>;
export type QuotationExtraction = z.infer<typeof QuotationExtractionSchema>;

export type FindingType =
  | "unreadable"
  | "missing_item"
  | "price_diff"
  | "line_math"
  | "total_mismatch"
  | "extra_item"
  | "vendor_missing";

export interface Finding {
  type: FindingType;
  severity: "risk" | "warn" | "info";
  item?: string;
  planP?: number;
  quoteP?: number;
  diffPct?: number;
  messageHi: string;
  messageEn: string;
}

export interface Comparison {
  status: "ok" | "mismatch" | "unreadable";
  /** One row per planned item: plan vs quotation (source = the shop whose quote is used). */
  matches: Array<{ planItem: string; planItemHi: string; quoteLine: string | null; planP: number; quoteP: number | null; source?: string | null }>;
  findings: Finding[];
  planTotalP: number;
  quoteLinesSumP: number;
  printedTotalP: number | null;
}

/** A quotation typed in by hand (used when photos cannot be read): one amount per planned item. */
export const ManualQuotationSchema = z.object({
  vendorName: z.string().trim().max(200).nullable().default(null),
  date: z.string().trim().max(40).nullable().default(null),
  items: z
    .array(z.object({ name: z.string().min(1).max(200), amount: z.number().nonnegative().max(1e9).nullable() }))
    .min(1)
    .max(50),
  printedTotal: z.number().nonnegative().max(1e10).nullable().default(null),
});
export type ManualQuotation = z.infer<typeof ManualQuotationSchema>;

/** Manual entry -> the same extraction shape the photo reader produces. Items left empty are "not on the quotation". */
export function manualToExtraction(m: ManualQuotation): QuotationExtraction {
  const lines = m.items.filter((i) => i.amount !== null && i.amount > 0).map((i) => ({ name: i.name, quantity: null, unitPrice: null, amount: i.amount as number }));
  return { readable: lines.length > 0, vendorName: m.vendorName || null, date: m.date || null, lines, printedTotal: m.printedTotal };
}
