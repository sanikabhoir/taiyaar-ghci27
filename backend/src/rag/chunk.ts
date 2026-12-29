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
    return l.length <= 90 || (letters.length > 0 && letters.replace(/[^A-Z]/g, "").length / letters.length > 0.6);
  }
  if (KEYWORD.test(l)) return true;
  const letters = l.replace(/[^A-Za-z]/g, "");
  return letters.length >= 8 && letters === letters.toUpperCase() && l.split(/\s+/).length >= 2 && l.length <= 100;
}

function splitLong(text: string, max: number): string[] {
  if (text.length <= max) return [text];
  const parts = text.split(/(?<=[.?!।])\s+|\n+/);
  const out: string[] = [];
  let cur = "";
  for (const p of parts) {
    if ((cur + " " + p).length > max && cur) {
      out.push(cur.trim());
      cur = "";
    }
    cur += " " + p;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

export function chunkPages(pages: PageText[], opts: { maxChars?: number; defaultSection?: string } = {}): Chunk[] {
  const max = opts.maxChars ?? 1400;
  const chunks: Chunk[] = [];
  let section = opts.defaultSection ?? "Introduction";
  let page: number | null = pages[0]?.page ?? null;
  let buf: string[] = [];

  const flush = () => {
    const body = buf.join("\n").trim();
    if (body.length >= 20) for (const piece of splitLong(body, max)) chunks.push({ section, page, text: piece });
    buf = [];
  };

  for (const p of pages) {
    const lines = p.text.split(/\n/);
    if (buf.length === 0) page = p.page;
    for (const line of lines) {
      if (isHeading(line)) {
        flush();
        section = line.trim().replace(/\s+/g, " ");
        page = p.page;
        buf.push(section);
      } else if (line.trim()) {
        if (buf.length === 0) page = p.page;
        buf.push(line.trim());
      }
    }
  }
  flush();
  return chunks;
}
