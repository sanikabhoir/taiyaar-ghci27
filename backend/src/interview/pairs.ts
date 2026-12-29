/**
 * "Fryer and burner 25 hazaar, packing machine dedh lakh": each amount with the thing it belongs to.
 * Deterministic. When it is not clear which amount belongs to what, it returns nothing (and the single
 * amount path reads one number back, as before).
 */
import { extractNumbers, numberPieces } from "../lib/hindiNumbers.js";
import { capitalise, isFiller, MIN_ITEM_PRICE, saysNone, wholeWords } from "./ruleExtract.js";

export interface Pair {
  /** "capex.<id>", "capex_extra" or a monthly cost field. */
  field: string;
  value: number;
  /** Only for capex_extra: the item's name. */
  name?: string;
}
interface Item {
  id: string;
  aliases?: string[];
}

/** Costs she may name together ("rent 5000, wages 8000, electricity 1200"). */
const COSTS: Record<string, string[]> = {
  raw_material_per_unit: ["raw material", "kaccha maal", "kacha maal", "कच्चा माल", "कच्चे माल"],
  monthly_rent: ["rent", "kiraya", "kiraaya", "किराया"],
  monthly_wages: ["wages", "wage", "salary", "salaries", "tankhwah", "tankhwa", "mazdoori", "तनख़्वाह", "वेतन", "मज़दूरी"],
  monthly_utilities: ["electricity", "light bill", "bijli", "water", "gas", "बिजली", "पानी", "गैस"],
  monthly_household_drawings: ["household", "ghar kharch", "ghar ka kharch", "घर ख़र्च", "घर का ख़र्च"],
};
/** Not a thing that is bought: "total 1.75 lakh", "I have 50,000 saved", "a loan of 2 lakh". */
const NOT_AN_ITEM = wholeWords(["total", "loan", "saving", "savings", "saved", "bachat", "कुल मिलाकर", "लोन", "बचत"]);

const clausesOf = (t: string) => t.split(/,(?!\d)|[;।\n]|\.(?=\s|$)/).filter((c) => c.trim());

function matchField(label: string, items: Item[]): string | null {
  const all: Array<[string, string]> = [
    ...items.flatMap((i) => (i.aliases ?? []).map((a): [string, string] => [`capex.${i.id}`, a])),
    ...Object.entries(COSTS).flatMap(([f, as]) => as.map((a): [string, string] => [f, a])),
  ];
  const hits = all.filter(([, a]) => wholeWords([a, `${a}s`]).test(label)).sort((a, b) => b[1].length - a[1].length);
  return hits[0]?.[0] ?? null;
}

const cleanLabel = (words: string) =>
  words
    .split(/\s+/)
    .filter((w) => w && !isFiller(w))
    .join(" ");

/** `current`: the question being answered; an amount without a name belongs to it. */
export function amountPairs(text: string, items: Item[], current: string | null): Pair[] {
  const equipment = current === "capex_extra" || Boolean(current?.startsWith("capex."));
  const out: Pair[] = [];
  let unnamed = 0;
  for (const clause of clausesOf(text)) {
    const pieces = numberPieces(clause.trim());
    const numbers = extractNumbers(clause).map((n) => n.value);
    const label = cleanLabel(pieces.flatMap((p) => ("words" in p ? [p.words] : [])).join(" "));
    if (numbers.length === 0) {
      const field = matchField(clause.toLowerCase().normalize("NFC"), items);
      if (field?.startsWith("capex.") && saysNone(clause)) out.push({ field, value: 0 }); // "packing machine not needed"
      else if (field?.startsWith("monthly_") && saysNone(clause)) out.push({ field, value: 0 }); // "no rent"
      continue;
    }
    // "2 fryers 40 hazaar": a small number next to a price is a count, not a price
    const big = numbers.some((n) => n >= MIN_ITEM_PRICE);
    const amounts = pieces.filter((p) => !("value" in p && big && p.value < MIN_ITEM_PRICE));
    const priced = amounts.filter((p) => "value" in p).length;
    const add = (words: string, value: number) => {
      const name = cleanLabel(words);
      if (!name) {
        unnamed += 1;
        if (priced > 1 || !current?.startsWith("capex.")) unnamed += 1; // whose amount is it? unclear
        else out.push({ field: current, value });
        return;
      }
      if (NOT_AN_ITEM.test(words)) return;
      const field = matchField(name, items) ?? matchField(words, items);
      if (field) {
        if (field.startsWith("capex.") && value < MIN_ITEM_PRICE) return;
        out.push({ field, value });
      } else if (equipment && value >= MIN_ITEM_PRICE) out.push({ field: "capex_extra", value, name: capitalise(name) });
    };
    if (priced === 1) {
      const v = amounts.find((p) => "value" in p) as { value: number };
      add(label, v.value);
      continue;
    }
    // several amounts in one clause: the name stands before each amount, or after it ("25 hazaar ka fryer dedh lakh ki ...")
    const after = "value" in amounts[0];
    amounts.forEach((p, i) => {
      if (!("value" in p)) return;
      const n = amounts[after ? i + 1 : i - 1];
      add(n && "words" in n ? n.words : "", p.value);
    });
  }
  if (unnamed > 1) return [];
  // "fryer 15 hazaar, burner 10 hazaar": two parts of one item, added up
  const merged: Pair[] = [];
  for (const p of out) {
    const same = p.field === "capex_extra" ? undefined : merged.find((m) => m.field === p.field);
    if (same && p.field.startsWith("capex.")) same.value += p.value;
    else if (same) same.value = p.value;
    else merged.push({ ...p });
  }
  return merged;
}
