/**
 * Small pdfkit helpers: buffer output, tables with page breaks, footers.
 * Font: Hind (Indian Type Foundry, SIL Open Font License, backend/assets/fonts), which has Devanagari,
 * Latin and the rupee sign (₹, checked in tests), so the same layout works for a Hindi or an English PDF. pdfkit shapes
 * Devanagari through fontkit's Indic shaper.
 */
import path from "node:path";
import PDFDocument from "pdfkit";
import type { Lang } from "../lib/lang.js";
import { BACKEND_DIR } from "../settings.js";

export type Doc = PDFKit.PDFDocument;

const FONT_DIR = path.join(BACKEND_DIR, "assets", "fonts");
export const FONT = { regular: "Hind", bold: "Hind-Bold" } as const;

/** Amounts are written with ₹ in PDFs in both languages (the embedded Hind font has the glyph). */
export const pdfText = (s: string) => s.replace(/\bRs\.? ?(?=\d)/g, "₹");

export function newDoc(): Doc {
  const doc = new PDFDocument({ size: "A4", margins: { top: 50, bottom: 60, left: 50, right: 50 }, bufferPages: true });
  doc.registerFont(FONT.regular, path.join(FONT_DIR, "Hind-Regular.ttf"));
  doc.registerFont(FONT.bold, path.join(FONT_DIR, "Hind-Bold.ttf"));
  doc.font(FONT.regular);
  return doc;
}

export function toBuffer(doc: Doc): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.end();
  });
}

export const contentWidth = (doc: Doc) => doc.page.width - doc.page.margins.left - doc.page.margins.right;

export function heading(doc: Doc, text: string, size = 14) {
  if (doc.y > doc.page.height - 140) doc.addPage();
  doc.moveDown(0.6).font(FONT.bold).fontSize(size).fillColor("#5e1032").text(text).fillColor("#111").font(FONT.regular).fontSize(10);
  doc.moveDown(0.3);
}

export function para(doc: Doc, text: string, size = 10) {
  doc.font(FONT.regular).fontSize(size).fillColor("#111").text(pdfText(text), { width: contentWidth(doc) });
  doc.moveDown(0.3);
}

/** Table; `widths` are fractions of the content width; columns from `rightFrom` are right-aligned. A row is as tall as its longest cell; the header is repeated after a page break. */
export function table(doc: Doc, header: string[], rows: string[][], widths: number[], opts: { rightFrom?: number; size?: number; boldLast?: boolean } = {}) {
  const size = opts.size ?? 9.5;
  const W = contentWidth(doc);
  const x0 = doc.page.margins.left;
  const cols = widths.map((w) => w * W);
  const minRowH = size + 9;
  const draw = (cells: string[], bold: boolean, shade: boolean) => {
    doc.font(bold ? FONT.bold : FONT.regular).fontSize(size);
    const extra = Math.max(...cells.map((c, i) => doc.heightOfString(pdfText(c) || " ", { width: cols[i] - 6 }))) - doc.currentLineHeight(true);
    const rowH = minRowH + Math.max(0, extra);
    if (doc.y + rowH > doc.page.height - doc.page.margins.bottom) {
      doc.addPage();
      if (!shade) draw(header, true, true);
      doc.font(bold ? FONT.bold : FONT.regular).fontSize(size);
    }
    const y = doc.y;
    if (shade) doc.rect(x0, y - 2, W, rowH).fill("#f3e8ec").fillColor("#111");
    let x = x0;
    cells.forEach((c, i) => {
      doc
        .font(bold ? FONT.bold : FONT.regular)
        .fontSize(size)
        .fillColor("#111")
        .text(pdfText(c), x + 3, y + 2, { width: cols[i] - 6, align: i >= (opts.rightFrom ?? 99) ? "right" : "left" });
      x += cols[i];
    });
    doc.x = x0;
    doc.y = y + rowH;
  };
  draw(header, true, true);
  rows.forEach((r, i) => draw(r, Boolean(opts.boldLast && i === rows.length - 1), false));
  doc.moveTo(x0, doc.y).lineTo(x0 + W, doc.y).strokeColor("#999").stroke();
  doc.moveDown(0.5);
}

export function footers(doc: Doc, left: string, lang: Lang) {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0; // allow writing in the footer area
    const pageText = lang === "hi" ? `पन्ना ${i + 1} / ${range.count}` : `Page ${i + 1} of ${range.count}`;
    doc
      .font(FONT.regular)
      .fontSize(7.5)
      .fillColor("#555")
      .text(left, doc.page.margins.left, doc.page.height - 40, { width: contentWidth(doc) - 70, lineBreak: true })
      .text(pageText, doc.page.width - doc.page.margins.right - 70, doc.page.height - 40, { width: 70, align: "right" });
    doc.page.margins.bottom = bottom;
  }
}

export function sampleBanner(doc: Doc, lang: Lang) {
  doc.save().rect(doc.page.margins.left, 16, contentWidth(doc), 22).fill("#fde68a");
  doc
    .fillColor("#7c2d12")
    .font(FONT.bold)
    .fontSize(10)
    .text(lang === "hi" ? "नमूना डेटा: काल्पनिक आवेदक, सिर्फ़ दिखाने के लिए" : "SAMPLE DATA - fictional applicant, for demonstration only", doc.page.margins.left, 21, {
      width: contentWidth(doc),
      align: "center",
    });
  doc.restore();
  doc.x = doc.page.margins.left;
  doc.y = doc.page.margins.top;
}
