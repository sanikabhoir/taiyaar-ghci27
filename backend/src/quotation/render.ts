/** Renders a SAMPLE quotation as a PNG (used by `npm run make-fixtures`). */
import { createCanvas } from "@napi-rs/canvas";
import { groupIndian } from "../engine/money.js";
import { rememberRendered } from "./read.js";
import type { SampleQuotation } from "./samples.js";

export function renderQuotation(s: SampleQuotation): Buffer {
  const W = 900;
  const H = 1100;
  const c = createCanvas(W, H);
  const g = c.getContext("2d");
  g.fillStyle = "#fbfaf5";
  g.fillRect(0, 0, W, H);
  g.fillStyle = "#111";
  g.font = "bold 40px sans-serif";
  g.fillText(s.extraction.vendorName ?? "", 50, 80);
  g.font = "22px sans-serif";
  g.fillText(s.address, 50, 118);
  g.fillText(`QUOTATION        Date: ${s.extraction.date ?? ""}`, 50, 170);
  g.fillText("To: Sample customer (demo)", 50, 205);
  g.fillRect(50, 230, W - 100, 3);
  g.font = "bold 22px sans-serif";
  const cols = [60, 500, 590, 710];
  ["Item", "Qty", "Rate (Rs)", "Amount (Rs)"].forEach((h, i) => g.fillText(h, cols[i], 265));
  g.font = "22px sans-serif";
  let y = 310;
  for (const ln of s.extraction.lines) {
    g.fillText(ln.name, cols[0], y);
    g.fillText(String(ln.quantity ?? ""), cols[1], y);
    g.fillText(ln.unitPrice === null ? "" : groupIndian(ln.unitPrice), cols[2], y);
    g.fillText(groupIndian(ln.amount), cols[3], y);
    y += 50;
  }
  g.fillRect(50, y - 20, W - 100, 2);
  g.font = "bold 26px sans-serif";
  g.fillText("TOTAL", cols[0], y + 25);
  g.fillText(s.extraction.printedTotal === null ? "" : groupIndian(s.extraction.printedTotal), cols[3], y + 25);
  g.font = "20px sans-serif";
  g.fillText("Prices valid for 30 days. Delivery and installation included.", 50, y + 90);
  // stamp: make it impossible to mistake for a real document
  g.save();
  g.translate(W / 2, H - 260);
  g.rotate(-0.25);
  g.strokeStyle = "#c62828";
  g.fillStyle = "#c62828";
  g.lineWidth = 6;
  g.strokeRect(-360, -70, 720, 140);
  g.font = "bold 40px sans-serif";
  g.fillText("SAMPLE - FICTIONAL VENDOR", -320, -5);
  g.font = "bold 28px sans-serif";
  g.fillText("Demo only. Not a real shop or quotation.", -290, 45);
  g.restore();
  const png = c.toBuffer("image/png");
  rememberRendered(png, s.extraction); // the offline mock reads back exactly what was drawn
  return png;
}
