import { describe, expect, it } from "vitest";
import { extractNumbers, parseNumber, parseYesNo } from "../../src/lib/hindiNumbers.js";

const CASES: Array<[string, number]> = [
  ["dedh lakh", 150000],
  ["dhai hazaar", 2500],
  ["saadhe teen sau", 350],
  ["paune do lakh", 175000],
  ["sava lakh", 125000],
  ["₹1,80,000", 180000],
  ["18k", 18000],
  ["१८ हज़ार", 18000],
  ["ek lakh bees hazaar paanch sau", 120500],
  ["teen sau pachaas", 350],
  ["do hazaar paanch sau", 2500],
  ["ek lakh aur bees hazaar", 120000],
  ["डेढ़ लाख", 150000],
  ["ढाई लाख", 250000],
  ["Rs. 500", 500],
  ["1.5 lakh", 150000],
  ["2 lakh 50 hazaar", 250000],
  ["pachees hazaar rupaye", 25000],
  ["saadhe paanch hazaar", 5500],
  ["mahine ka 3000", 3000],
  ["dedh sau", 150],
  ["chaar sau", 400],
  ["aadha lakh", 50000],
  ["athara hazaar", 18000],
  ["teen hazaar ka kiraya", 3000],
  ["18,000 rupaye", 18000],
  ["18000", 18000],
  ["atharah hazaar", 18000],
  ["sau", 100],
  ["nabbe", 90],
  ["chautis saal", 34],
  ["ek crore", 10000000],
  ["paanch sau", 500],
  ["sava do sau", 225],
  ["Rs 2,50,000/-", 250000],
  ["सवा लाख", 125000],
  ["eighteen thousand", 18000],
  ["2.5 lakh", 250000],
  ["saath hazaar", 60000],
  ["chhe hazaar", 6000],
  ["dus hazaar", 10000],
];

describe("Hindi number normaliser", () => {
  it(`parses ${CASES.length} phrasings (>= 30)`, () => {
    expect(CASES.length).toBeGreaterThanOrEqual(30);
  });
  for (const [text, value] of CASES) {
    it(`"${text}" -> ${value}`, () => expect(parseNumber(text)).toBe(value));
  }
  it("separates several numbers and ranges", () => {
    expect(extractNumbers("18,000 ki machine aur 5000 ka table").map((s) => s.value)).toEqual([18000, 5000]);
    expect(extractNumbers("4-5 packet").map((s) => s.value)).toEqual([4, 5]);
    expect(extractNumbers("10 se 12").map((s) => s.value)).toEqual([10, 12]);
    expect(extractNumbers("das machine, kul ek lakh assi hazaar").map((s) => s.value)).toEqual([10, 180000]);
  });
  it("percent and decimals", () => {
    expect(parseNumber("25%")).toBe(25);
    expect(parseNumber("11.5 percent")).toBe(11.5);
  });
  it("returns null when there is no number", () => {
    expect(parseNumber("pata nahi")).toBeNull();
    expect(parseNumber("")).toBeNull();
  });
  it("strict mode ignores ambiguous words like 'saath' (with) and 'do' (give)", () => {
    const t = "Aapko roz lagbhag 60 packet bechne honge, iske saath do baar check karein";
    expect(extractNumbers(t, { strict: true }).map((s) => s.value)).toEqual([60]);
    expect(extractNumbers("do lakh", { strict: true }).map((s) => s.value)).toEqual([200000]);
  });
});

describe("yes / no", () => {
  it.each([
    ["haan", "yes"],
    ["haan ji, sahi hai", "yes"],
    ["ji", "yes"],
    ["हाँ", "yes"],
    ["nahi", "no"],
    ["galat hai", "no"],
    ["theek nahi hai", "no"],
    ["नहीं", "no"],
    ["shayad", null],
  ])("%s -> %s", (t, v) => expect(parseYesNo(t)).toBe(v));
});

describe("digits followed by a number word", () => {
  it("'200 एक नग' is 200 and 1, not 201", () => {
    expect(extractNumbers("₹200 एक नग का दाम", { strict: true }).map((n) => n.value)).not.toContain(201);
    expect(extractNumbers("200 ek piece", {}).map((n) => n.value)).toEqual([200, 1]);
    expect(extractNumbers("2 लाख 50 हज़ार").map((n) => n.value)).toEqual([250000]);
  });
});
