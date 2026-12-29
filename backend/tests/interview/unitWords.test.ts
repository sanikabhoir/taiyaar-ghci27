/** C14: "2 garment stitched a day", "Selling price of one unit (garment stitched)", "2 सिला हुआ कपड़ा". */
import { describe, expect, it } from "vitest";
import { readback } from "../../src/interview/fields.js";
import { newState, templateQuestion } from "../../src/interview/flow.js";
import { benchLookup } from "../../src/services/bench.js";

const tailoring = () => {
  const s = newState();
  s.values.business_type = { value: "tailoring", confirmed: true } as never;
  return s;
};
const ctx = { unit: { en: "garment", hi: "कपड़ा" }, units: { en: "garments", hi: "कपड़े" } };

describe("unit nouns in the chat", () => {
  it("'one garment' in price questions; 'how many garments' in count questions", () => {
    const s = tailoring();
    expect(templateQuestion("price_per_unit", s, benchLookup).en).toContain("one garment");
    expect(templateQuestion("price_per_unit", s, benchLookup).hi).toContain("एक कपड़ा");
    expect(templateQuestion("daily_capacity", s, benchLookup).en).toContain("garments");
    expect(templateQuestion("daily_capacity", s, benchLookup).hi).toContain("कपड़े");
    expect(templateQuestion("expected_units_per_day", s, benchLookup).en).toMatch(/how many garments/i);
    for (const f of ["price_per_unit", "daily_capacity", "expected_units_per_day"]) {
      expect(templateQuestion(f, s, benchLookup).en).not.toMatch(/stitched|count of|\(garment/);
    }
  });
  it("read-backs: '2 garments a day', '1 garment a day', '2 कपड़े'", () => {
    expect(readback("expected_units_per_day", 2, ctx, "en")).toContain("2 garments a day");
    expect(readback("expected_units_per_day", 1, ctx, "en")).toContain("1 garment a day");
    expect(readback("daily_capacity", 2, ctx, "hi")).toContain("2 कपड़े");
    expect(readback("price_per_unit", 350, ctx, "en")).toContain("the price of one garment");
  });
});
