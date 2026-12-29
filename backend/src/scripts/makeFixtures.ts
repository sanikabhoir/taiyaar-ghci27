/**
 * Generates deterministic test fixtures:
 *  - data/fixtures/audio/*.wav + transcripts.json (mock STT: tone files mapped to Hindi transcripts)
 *  - data/fixtures/quotations/*.png + index.json (SAMPLE quotations from fictional vendors; mock vision
 *    maps each image's sha256 to the extraction it was drawn from)
 * Run: npm run make-fixtures -w backend
 */
import fs from "node:fs";
import path from "node:path";
import { getSettings } from "../settings.js";
import { sha256 } from "../quotation/read.js";
import { renderQuotation } from "../quotation/render.js";
import { SAMPLE_QUOTATIONS } from "../quotation/samples.js";
import { makeWav } from "../speech/wav.js";

const dataDir = getSettings().dataDir;

function tone(freq: number, seconds: number, rate = 16000): Buffer {
  const n = Math.round(seconds * rate);
  const s = new Int16Array(n);
  for (let i = 0; i < n; i++) s[i] = Math.round(3000 * Math.sin((2 * Math.PI * freq * i) / rate));
  return makeWav(s, rate);
}

export function makeAudioFixtures(): void {
  const dir = path.join(dataDir, "fixtures", "audio");
  fs.mkdirSync(dir, { recursive: true });
  const items = [
    { file: "meena_name.wav", text: "Mera naam Meena hai", lang: "hi", freq: 440 },
    { file: "meena_business.wav", text: "Main silai ka kaam karna chahti hoon, ladies tailoring", lang: "hi", freq: 523 },
    { file: "meena_rent.wav", text: "teen hazaar kiraya", lang: "hi", freq: 587 },
    { file: "haan.wav", text: "haan", lang: "hi", freq: 659 },
  ];
  for (const it of items) fs.writeFileSync(path.join(dir, it.file), tone(it.freq, 1));
  fs.writeFileSync(
    path.join(dir, "transcripts.json"),
    JSON.stringify(items.map(({ file, text, lang }) => ({ file, text, lang })), null, 2) + "\n",
  );
  console.log(`audio fixtures written to ${dir}`);
}

export function makeQuotationFixtures(): void {
  const dir = path.join(dataDir, "fixtures", "quotations");
  fs.mkdirSync(dir, { recursive: true });
  const index: Record<string, unknown> = {};
  for (const s of SAMPLE_QUOTATIONS) {
    const png = renderQuotation(s);
    fs.writeFileSync(path.join(dir, `${s.id}.png`), png);
    index[sha256(png)] = s.extraction;
  }
  fs.writeFileSync(path.join(dir, "index.json"), JSON.stringify(index, null, 2) + "\n");
  console.log(`quotation fixtures written to ${dir}`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]).endsWith("makeFixtures.ts");
if (isMain) {
  makeAudioFixtures();
  makeQuotationFixtures();
}
