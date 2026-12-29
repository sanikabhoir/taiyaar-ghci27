/** Text extraction: PDF (per page, via unpdf/pdf.js) and saved official HTML pages. */
import { extractText, getDocumentProxy } from "unpdf";

export interface PageText {
  page: number | null;
  text: string;
}

export async function pdfPages(buf: Buffer): Promise<PageText[]> {
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const { text } = await extractText(pdf, { mergePages: false });
  return (text as string[]).map((t, i) => ({ page: i + 1, text: t }));
}

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": " ", "&rsquo;": "’", "&lsquo;": "‘" };

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg|header|footer|nav)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article|dt|dd)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[#a-z0-9]+;/gi, (e) => ENTITIES[e.toLowerCase()] ?? (e.startsWith("&#") ? String.fromCharCode(Number(e.replace(/\D/g, ""))) : " "))
    .replace(/\r/g, "")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

/** Text of a scanned PDF, saved with "=== PAGE n" before each page. */
export function textPages(text: string): PageText[] {
  const parts = text.split(/^=== PAGE (\d+)[^\n]*\n/m);
  const pages: PageText[] = [];
  for (let i = 1; i < parts.length; i += 2) pages.push({ page: Number(parts[i]), text: parts[i + 1] });
  return pages;
}

export function htmlPages(html: string): PageText[] {
  return [{ page: null, text: htmlToText(html) }];
}
