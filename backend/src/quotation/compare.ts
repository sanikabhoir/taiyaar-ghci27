/**
 * Deterministic quotation check (no LLM): compares the vision extraction with the items in her
 * project file. All amounts are integer paise; messages are built from these numbers only.
 *  - missing item: a planned item with no line on the quotation
 *  - price difference: a matched line differs from the plan by more than the tolerance (5%)
 *  - line maths: quantity x unit price != line amount
 *  - total mismatch: the printed total != the sum of the lines
 */
import { formatInr, type Paise, round1, sumPaise, toPaise } from "../engine/money.js";
import type { CapexItem } from "../engine/types.js";
import type { Comparison, Finding, QuotationExtraction } from "./types.js";

export const PRICE_TOLERANCE = 0.05;
const RUPEE_SLACK_P = 100; // 1 rupee rounding slack on printed sums

const GENERIC = new Set(["machine", "machines", "set", "aur", "and", "the", "of", "nos", "no", "pcs", "piece", "ka", "ki", "ke", "ya", "or", "with", "type", "new"]);
const ALIASES: Record<string, string> = {
  sewing: "silai",
  stitching: "silai",
  silaai: "silai",
  kadhai: "embroidery_or_kadhai",
  embroidery: "embroidery",
  computerised: "",
  computerized: "",
  chairs: "chair",
  mirrors: "mirror",
  tables: "table",
  utensils: "bartan",
  bartan: "bartan",
};

export function tokens(name: string): string[] {
  const raw = name
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (w in ALIASES ? ALIASES[w] : w))
    .filter(Boolean);
  const specific = raw.filter((w) => !GENERIC.has(w));
  return [...new Set(specific.length ? specific : raw)];
}

/** Share of the planned item's words found in the quotation line (0..1). */
export function matchScore(planName: string, lineName: string): number {
  const p = tokens(planName);
  if (!p.length) return 0;
  const l = new Set(tokens(lineName));
  return p.filter((w) => l.has(w)).length / p.length;
}

const pct = (a: Paise, b: Paise) => round1(((a - b) / b) * 100);
const hiName = (it: CapexItem) => it.labelHi ?? it.name;

export function compareQuotation(planItems: CapexItem[], q: QuotationExtraction): Comparison {
  const planTotalP = sumPaise(planItems.map((i) => toPaise(i.amount)));
  if (!q.readable || q.lines.length === 0) {
    return {
      status: "unreadable",
      matches: [],
      findings: [
        {
          type: "unreadable",
          severity: "risk",
          messageHi: "कोटेशन साफ़ पढ़ा नहीं गया। सीधी, पूरी रोशनी में फ़ोटो लीजिए, या रक़म लिखकर भरिए।",
          messageEn: "The quotation could not be read. Take a straight, well-lit photo, or type the rates.",
        },
      ],
      planTotalP,
      quoteLinesSumP: 0,
      printedTotalP: q.printedTotal === null ? null : toPaise(q.printedTotal),
    };
  }

  // A line typed by hand against a planned item carries that item's name: show its Hindi label.
  const lineHi = (name: string) => hiName(planItems.find((i) => i.name === name) ?? { name, amount: 0, kind: "other" });

  // greedy best-first assignment of quotation lines to planned items
  const pairs: Array<{ p: number; l: number; s: number }> = [];
  planItems.forEach((it, p) => q.lines.forEach((ln, l) => pairs.push({ p, l, s: matchScore(it.name, ln.name) })));
  pairs.sort((a, b) => b.s - a.s);
  const planToLine = new Map<number, number>();
  const usedLines = new Set<number>();
  for (const { p, l, s } of pairs) {
    if (s < 0.5 || planToLine.has(p) || usedLines.has(l)) continue;
    planToLine.set(p, l);
    usedLines.add(l);
  }

  const findings: Finding[] = [];
  const matches: Comparison["matches"] = planItems.map((it, p) => {
    const planP = toPaise(it.amount);
    const l = planToLine.get(p);
    if (l === undefined) {
      findings.push({
        type: "missing_item",
        severity: "risk",
        item: it.name,
        planP,
        messageHi: `कोटेशन में "${hiName(it)}" नहीं है। दुकानदार से इसका दाम भी इसी कोटेशन में लिखवाइए।`,
        messageEn: `"${it.name}" is not on the quotation. Ask the vendor to add its price.`,
      });
      return { planItem: it.name, planItemHi: hiName(it), quoteLine: null, planP, quoteP: null, source: null };
    }
    const line = q.lines[l];
    const quoteP = toPaise(line.amount);
    if (planP > 0 && Math.abs(quoteP - planP) / planP > PRICE_TOLERANCE) {
      const d = pct(quoteP, planP);
      const more = d > 0;
      findings.push({
        type: "price_diff",
        severity: "warn",
        item: it.name,
        planP,
        quoteP,
        diffPct: d,
        messageHi: `"${hiName(it)}": योजना में ${formatInr(planP)}, कोटेशन में ${formatInr(quoteP)} (${Math.abs(d)}% ${more ? "ज़्यादा" : "कम"})। परियोजना रिपोर्ट को कोटेशन के हिसाब से बदलें, या दुकानदार से बात करें।`,
        messageEn: `"${it.name}": ${formatInr(planP)} in the plan, ${formatInr(quoteP)} on the quotation (${Math.abs(d)}% ${more ? "more" : "less"}). Update the report to match, or talk to the vendor.`,
      });
    }
    return { planItem: it.name, planItemHi: hiName(it), quoteLine: line.name, planP, quoteP, source: q.vendorName };
  });

  q.lines.forEach((ln, l) => {
    if (ln.quantity !== null && ln.unitPrice !== null) {
      const expectP = Math.round(ln.quantity * toPaise(ln.unitPrice));
      const amountP = toPaise(ln.amount);
      if (Math.abs(expectP - amountP) > RUPEE_SLACK_P) {
        findings.push({
          type: "line_math",
          severity: "risk",
          item: ln.name,
          planP: expectP,
          quoteP: amountP,
          messageHi: `"${lineHi(ln.name)}": ${ln.quantity} x ${formatInr(toPaise(ln.unitPrice))} = ${formatInr(expectP)} होना चाहिए, पर लिखा है ${formatInr(amountP)}। दुकानदार से सही करवाइए।`,
          messageEn: `"${ln.name}": ${ln.quantity} x ${formatInr(toPaise(ln.unitPrice))} should be ${formatInr(expectP)}, but it says ${formatInr(amountP)}. Ask the vendor to correct it.`,
        });
      }
    }
    if (!usedLines.has(l)) {
      findings.push({
        type: "extra_item",
        severity: "info",
        item: ln.name,
        quoteP: toPaise(ln.amount),
        messageHi: `कोटेशन की एक चीज़ ("${lineHi(ln.name)}") आपकी योजना में नहीं है। ज़रूरत हो तो योजना में जोड़िए, वरना कोटेशन से हटवाइए।`,
        messageEn: `"${ln.name}" is not in your plan. Add it to the plan if needed, or have it removed.`,
      });
    }
  });

  const quoteLinesSumP = sumPaise(q.lines.map((ln) => toPaise(ln.amount)));
  const printedTotalP = q.printedTotal === null ? null : toPaise(q.printedTotal);
  if (printedTotalP !== null && Math.abs(printedTotalP - quoteLinesSumP) > RUPEE_SLACK_P) {
    findings.push({
      type: "total_mismatch",
      severity: "risk",
      planP: quoteLinesSumP,
      quoteP: printedTotalP,
      messageHi: `कोटेशन का कुल जोड़ ग़लत है: सारी पंक्तियों का जोड़ ${formatInr(quoteLinesSumP)} है, पर कुल ${formatInr(printedTotalP)} लिखा है। बैंक यह पकड़ लेगा; सही कोटेशन लीजिए।`,
      messageEn: `The quotation total is wrong: the lines add up to ${formatInr(quoteLinesSumP)} but the total says ${formatInr(printedTotalP)}. Get a corrected quotation.`,
    });
  }
  // E20: ask only for what is actually missing
  if (!q.vendorName || !q.date) {
    const both = !q.vendorName && !q.date;
    findings.push({
      type: "vendor_missing",
      severity: "warn",
      messageHi: both
        ? "कोटेशन पर दुकान का नाम और तारीख़ नहीं है। बैंक इनके बिना कोटेशन नहीं मानेगा; दुकानदार से लिखवाइए।"
        : !q.vendorName
          ? "कोटेशन पर दुकान का नाम नहीं है। बैंक इसके बिना कोटेशन नहीं मानेगा; दुकानदार से लिखवाइए।"
          : "कोटेशन पर तारीख़ नहीं है। बैंक इसके बिना कोटेशन नहीं मानेगा; दुकानदार से लिखवाइए।",
      messageEn: both
        ? "The quotation has no shop's name and no date. Banks will not accept it without them: ask the vendor to add them."
        : !q.vendorName
          ? "The quotation has no shop's name. Banks will not accept it without it: ask the vendor to add it."
          : "The quotation has no date. Banks will not accept it without one: ask the vendor to add it.",
    });
  }

  const order = { risk: 0, warn: 1, info: 2 } as const;
  findings.sort((a, b) => order[a.severity] - order[b.severity]);
  const status = findings.some((f) => f.severity !== "info") ? "mismatch" : "ok";
  return { status, matches, findings, planTotalP, quoteLinesSumP, printedTotalP };
}

/**
 * E21: several quotations together. For each planned item the lowest matching quote is used (and which shop
 * gave it). An item is "missing" only if no quotation has it. Problems on a single quotation (wrong sums,
 * no date, extra items) are still reported, naming the shop.
 */
export function combineQuotations(planItems: CapexItem[], list: Array<{ id: string; extraction: QuotationExtraction }>): Comparison {
  const planTotalP = sumPaise(planItems.map((i) => toPaise(i.amount)));
  const each = list.map((x, n) => ({ ...x, label: x.extraction.vendorName || `#${n + 1}`, c: compareQuotation(planItems, x.extraction) }));
  if (each.length <= 1) return each[0]?.c ?? { status: "unreadable", matches: [], findings: [], planTotalP, quoteLinesSumP: 0, printedTotalP: null };
  const readable = each.filter((e) => e.c.status !== "unreadable");
  const findings: Finding[] = [];
  const matches: Comparison["matches"] = planItems.map((it, p) => {
    const planP = toPaise(it.amount);
    const offers = readable.map((e) => ({ m: e.c.matches[p], label: e.label })).filter((o) => o.m.quoteP !== null);
    if (!offers.length) {
      findings.push({
        type: "missing_item",
        severity: "risk",
        item: it.name,
        planP,
        messageHi: `आपके किसी भी कोटेशन में "${hiName(it)}" का दाम नहीं है। किसी दुकान से इसका कोटेशन भी लीजिए।`,
        messageEn: `None of your quotations has a price for "${it.name}". Get a quotation for it too.`,
      });
      return { planItem: it.name, planItemHi: hiName(it), quoteLine: null, planP, quoteP: null, source: null };
    }
    const best = offers.reduce((a, b) => ((b.m.quoteP as number) < (a.m.quoteP as number) ? b : a));
    const quoteP = best.m.quoteP as number;
    if (planP > 0 && Math.abs(quoteP - planP) / planP > PRICE_TOLERANCE) {
      const d = pct(quoteP, planP);
      const more = d > 0;
      findings.push({
        type: "price_diff",
        severity: "warn",
        item: it.name,
        planP,
        quoteP,
        diffPct: d,
        messageHi: `"${hiName(it)}": योजना में ${formatInr(planP)}, सबसे कम कोटेशन ${formatInr(quoteP)} (${Math.abs(d)}% ${more ? "ज़्यादा" : "कम"})। परियोजना रिपोर्ट को कोटेशन के हिसाब से बदलें, या दुकानदार से बात करें।`,
        messageEn: `"${it.name}": ${formatInr(planP)} in the plan, lowest quotation ${formatInr(quoteP)} (${Math.abs(d)}% ${more ? "more" : "less"}). Update the report to match, or talk to the vendor.`,
      });
    }
    return { planItem: it.name, planItemHi: hiName(it), quoteLine: best.m.quoteLine, planP, quoteP, source: best.label };
  });
  for (const e of each)
    for (const f of e.c.findings)
      if (f.type !== "missing_item" && f.type !== "price_diff")
        findings.push({ ...f, messageHi: `${e.label}: ${f.messageHi}`, messageEn: `${e.label}: ${f.messageEn}` });
  const order = { risk: 0, warn: 1, info: 2 } as const;
  findings.sort((a, b) => order[a.severity] - order[b.severity]);
  const quoteLinesSumP = sumPaise(matches.map((m) => m.quoteP ?? 0));
  const status = !readable.length ? "unreadable" : findings.some((f) => f.severity !== "info") ? "mismatch" : "ok";
  return { status, matches, findings, planTotalP, quoteLinesSumP, printedTotalP: null };
}

/** All numbers appearing in a comparison (for the number validator, if an LLM ever explains it). */
export function comparisonNumbers(c: Comparison): number[] {
  const out: number[] = [];
  for (const f of c.findings) for (const v of [f.planP, f.quoteP]) if (v !== undefined) out.push(Math.round(v / 100));
  for (const f of c.findings) if (f.diffPct !== undefined) out.push(Math.abs(f.diffPct));
  return out;
}
