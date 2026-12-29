/**
 * SAMPLE quotations for the demo and tests. The vendors are FICTIONAL (names chosen to be
 * obviously made-up: "Namoona" = sample, "Udaharan" = example, "Kalpit" = imaginary) and every image
 * is stamped "SAMPLE - FICTIONAL VENDOR". They are written against Meena's sample plan.
 */
import type { CapexItem } from "../engine/types.js";
import type { QuotationExtraction } from "./types.js";

export interface SampleQuotation {
  id: string;
  titleHi: string;
  titleEn: string;
  address: string;
  extraction: QuotationExtraction;
}

const meenaLines = {
  silai: { name: "Silai machine (sewing machine), industrial", quantity: 10, unitPrice: 18000, amount: 180000 },
  overlock: { name: "Overlock machine", quantity: 2, unitPrice: 22000, amount: 44000 },
  table: { name: "Cutting table and furniture", quantity: 1, unitPrice: 40000, amount: 40000 },
  embroidery: { name: "Computerised embroidery machine", quantity: 1, unitPrice: 250000, amount: 250000 },
};

export const SAMPLE_QUOTATIONS: SampleQuotation[] = [
  {
    id: "q1_match",
    titleHi: "नमूना 1: सब कुछ मेल खाता है",
    titleEn: "Sample 1: everything matches",
    address: "Shop 12, Fictional Market, Sample Nagar",
    extraction: {
      readable: true,
      vendorName: "Namoona Silai Machine Bhandar",
      date: "02-12-2026",
      lines: [meenaLines.silai, meenaLines.overlock, meenaLines.table, meenaLines.embroidery],
      printedTotal: 514000,
    },
  },
  {
    id: "q2_missing",
    titleHi: "नमूना 2: एक मशीन छूट गई",
    titleEn: "Sample 2: one machine missing",
    address: "Plot 7, Imaginary Road, Udaharanpur",
    extraction: {
      readable: true,
      vendorName: "Udaharan Traders",
      date: "03-12-2026",
      lines: [meenaLines.silai, meenaLines.overlock, meenaLines.table],
      printedTotal: 264000,
    },
  },
  {
    id: "q3_price",
    titleHi: "नमूना 3: दाम ज़्यादा और जोड़ ग़लत",
    titleEn: "Sample 3: higher price and wrong total",
    address: "1st Floor, Make-Believe Complex, Kalpitganj",
    extraction: {
      readable: true,
      vendorName: "Kalpit Machinery Mart",
      date: "04-12-2026",
      lines: [{ ...meenaLines.silai, unitPrice: 19800, amount: 198000 }, meenaLines.overlock, meenaLines.table, meenaLines.embroidery],
      printedTotal: 540000,
    },
  },
];

export const sampleById = (id: string) => SAMPLE_QUOTATIONS.find((s) => s.id === id);

/**
 * E18: SAMPLE quotations generated from HER plan (fictional vendors, stamped as samples):
 *  - match: every planned item at the planned price;
 *  - higher: the biggest item about 10% dearer (so it is flagged), total printed correctly;
 *  - missing: the smallest item left out.
 */
export type PlanSampleId = "match" | "higher" | "missing";
export const PLAN_SAMPLE_IDS: PlanSampleId[] = ["match", "higher", "missing"];

const today = () => new Date().toISOString().slice(0, 10);
const lineOf = (name: string, amount: number) => ({ name, quantity: 1, unitPrice: amount, amount });
const total = (lines: Array<{ amount: number }>) => lines.reduce((a, l) => a + l.amount, 0);
const dearer = (a: number) => (a >= 10000 ? Math.ceil((a * 1.1) / 100) * 100 : Math.round(a * 1.1));

export function samplesFor(plan: CapexItem[]): Array<SampleQuotation & { id: PlanSampleId }> {
  const items = plan.filter((i) => i.amount > 0);
  const base = items.map((i) => lineOf(i.name, i.amount));
  const biggest = items.reduce((b, it, i) => (it.amount > items[b].amount ? i : b), 0);
  const smallest = items.reduce((b, it, i) => (it.amount < items[b].amount ? i : b), 0);
  const higher = base.map((l, i) => (i === biggest ? lineOf(l.name, dearer(l.amount)) : l));
  // with a single planned item, the "missing" sample still needs one line: a delivery charge that is not in her plan
  const missing = items.length > 1 ? base.filter((_, i) => i !== smallest) : [lineOf("Delivery charges", 500)];
  const date = today();
  return [
    {
      id: "match",
      titleHi: "नमूना 1: सब कुछ योजना से मेल खाता है",
      titleEn: "Sample 1: everything matches your plan",
      address: "Shop 12, Fictional Market, Sample Nagar",
      extraction: { readable: true, vendorName: "Namoona Machine Bhandar", date, lines: base, printedTotal: total(base) },
    },
    {
      id: "higher",
      titleHi: "नमूना 2: एक चीज़ का दाम थोड़ा ज़्यादा",
      titleEn: "Sample 2: one item slightly dearer",
      address: "1st Floor, Make-Believe Complex, Kalpitganj",
      extraction: { readable: true, vendorName: "Kalpit Traders", date, lines: higher, printedTotal: total(higher) },
    },
    {
      id: "missing",
      titleHi: "नमूना 3: एक चीज़ छूट गई",
      titleEn: "Sample 3: one item missing",
      address: "Plot 7, Imaginary Road, Udaharanpur",
      extraction: { readable: true, vendorName: "Udaharan Stores", date, lines: missing, printedTotal: total(missing) },
    },
  ];
}
