/**
 * Chunk by section heading, keeping the page each chunk starts on. Long sections are split at
 * paragraph/sentence boundaries; every piece keeps its section heading.
 */
import type { PageText } from "./extract.js";

export interface Chunk {
  section: string;
  page: number | null;
  text: string;
}

const NUMBERED = /^\s*((\d+(\.\d+)*)|[IVX]+|[A-Z])[.)]\s+\S.{2,160}$/;
const KEYWORD = /^\s*(chapter|section|annexure|appendix|part)\b.{0,120}$/i;

export function isHeading(line: string): boolean {
  const l = line.trim();
  if (l.length < 4 || l.length > 170) return false;
  if (NUMBERED.test(l)) {
    // a numbered line is a heading if it is short or mostly upper case (e.g. "4. WHAT ARE THE OFFERINGS?")
    const letters = l.replace(/[^A-Za-z]/g, "");
    return (l.length <= 90 && !/^\d+\)/.test(l)) || (letters.length > 0 && letters.replace(/[^A-Z]/g, "").length / letters.length > 0.6);
  }
  if (KEYWORD.test(l)) return true;
  const letters = l.replace(/[^A-Za-z]/g, "");
  return letters.length >= 8 && letters === letters.toUpperCase() && l.split(/\s+/).length >= 2 && l.length <= 100;
}

interface Line {
  text: string;
  page: number | null;
}

/** Pieces of at most `max` characters, cut between sentences or lines and where the page turns; each keeps its page. */
function splitLong(lines: Line[], max: number): Line[] {
  const whole = lines.map((l) => l.text).join("\n").trim();
  if (whole.length <= max) return [{ text: whole, page: lines[0].page }];
  const parts = lines.flatMap((l) => l.text.split(/(?<=[.?!।])\s+/).map((text) => ({ text, page: l.page })));
  const out: Line[] = [];
  let cur: Line | null = null;
  for (const p of parts) {
    if (cur && (`${cur.text} ${p.text}`.length > max || (p.page !== cur.page && cur.text.length >= 150))) {
      out.push(cur);
      cur = null;
    }
    cur = cur ? { text: `${cur.text} ${p.text}`, page: cur.page } : { ...p };
  }
  if (cur) out.push(cur);
  return out;
}

export function chunkPages(pages: PageText[], opts: { maxChars?: number; defaultSection?: string } = {}): Chunk[] {
  const max = opts.maxChars ?? 1400;
  const chunks: Chunk[] = [];
  let section = opts.defaultSection ?? "Introduction";
  let buf: Line[] = [];

  const flush = () => {
    if (buf.map((l) => l.text).join("\n").trim().length >= 20) for (const piece of splitLong(buf, max)) chunks.push({ section, ...piece });
    buf = [];
  };

  for (const { text, page } of pages) {
    for (const line of text.split(/\n/)) {
      if (isHeading(line)) {
        flush();
        section = line.trim().replace(/\s+/g, " ");
        buf.push({ text: section, page });
      } else if (line.trim()) buf.push({ text: line.trim(), page });
    }
  }
  flush();
  return chunks;
}
