/** Reads a quotation photo with the vision model (or the offline mock). */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { registerMock } from "../llm/mock.js";
import type { LLMProvider } from "../llm/types.js";
import { getSettings } from "../settings.js";
import { type QuotationExtraction, QuotationExtractionSchema } from "./types.js";

export const QUOTATION_DIR = () => path.join(getSettings().dataDir, "fixtures", "quotations");
const UNREADABLE: QuotationExtraction = { readable: false, vendorName: null, date: null, lines: [], printedTotal: null };

export const sha256 = (b: Buffer) => crypto.createHash("sha256").update(b).digest("hex");

/** Images rendered in this process (samples made from her plan), by hash: what the mock "sees" on them. */
const rendered = new Map<string, QuotationExtraction>();
export function rememberRendered(image: Buffer, extraction: QuotationExtraction) {
  if (rendered.size > 500) rendered.clear();
  rendered.set(sha256(image), extraction);
}

/** Mock vision: rendered samples and the committed sample images map (by hash) to their contents. */
registerMock("quotation.read", (req) => {
  if (req.image && rendered.has(sha256(req.image))) return rendered.get(sha256(req.image));
  const index = path.join(QUOTATION_DIR(), "index.json");
  if (!req.image || !fs.existsSync(index)) return UNREADABLE;
  const map = JSON.parse(fs.readFileSync(index, "utf8")) as Record<string, QuotationExtraction>;
  return map[sha256(req.image)] ?? UNREADABLE;
});

export async function readQuotation(llm: LLMProvider, image: Buffer, mimeType: string): Promise<QuotationExtraction> {
  return llm.vision({
    task: "quotation.read",
    system:
      "You read photos of Indian vendor quotations for a small-business loan file. Copy what is printed; never " +
      "calculate, correct or guess. Amounts in rupees as plain numbers. If a value is not printed, use null. If the " +
      "photo is not a quotation or cannot be read, set readable to false and return no lines.",
    prompt: "Read this quotation: vendor name, date, each line (item name, quantity, unit price, amount) and the printed grand total.",
    context: {},
    schema: QuotationExtractionSchema,
    image,
    mimeType,
  });
}
