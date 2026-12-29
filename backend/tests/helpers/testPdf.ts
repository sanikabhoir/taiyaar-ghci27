/**
 * Builds a small TEST FIXTURE PDF of a FICTIONAL scheme ("Gramin Udyam Sahayata Yojana") written for
 * these tests. It is NOT an official document and none of its rules are real.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import PDFDocument from "pdfkit";

export const TEST_SECTIONS: Array<{ heading: string; body: string }> = [
  { heading: "1. ELIGIBILITY OF APPLICANTS", body: "Any applicant above 21 years of age who lives in a rural block may apply. Students in full-time study are not eligible." },
  { heading: "2. PROJECT COST CEILING", body: "The maximum project cost under this test scheme is 7 lakh rupees for service units and 12 lakh rupees for manufacturing units." },
  { heading: "3. MARGIN MONEY GRANT", body: "A margin money grant of 30 percent of the project cost is placed with the financing bank as a term deposit." },
  { heading: "4. OWN CONTRIBUTION BY THE BENEFICIARY", body: "The beneficiary must bring an own contribution of 8 percent of the project cost before the first disbursement." },
  { heading: "5. ENTREPRENEURSHIP TRAINING", body: "Every beneficiary must complete a 9 day entrepreneurship training programme at a listed training centre before the loan is released." },
  { heading: "6. UDYAM REGISTRATION", body: "The enterprise must obtain an Udyam registration certificate, which is free of cost on the government portal." },
  { heading: "7. FOOD SAFETY REGISTRATION", body: "Units making food products such as namkeen, papad or pickles must hold a food safety registration before sale." },
  { heading: "8. NEGATIVE LIST OF ACTIVITIES", body: "Activities such as liquor shops, tobacco products and plastic carry bags cannot be financed under this test scheme." },
  { heading: "9. DOCUMENTS TO BE SUBMITTED", body: "The applicant submits a photograph, address proof, a project report and quotations for machinery." },
  { heading: "10. REPAYMENT SCHEDULE", body: "The loan is repaid in equal monthly instalments over a repayment period of 5 to 7 years." },
  { heading: "11. MORATORIUM PERIOD", body: "The bank may allow a moratorium of up to 4 months on instalments after the loan is disbursed." },
  { heading: "12. CHOICE OF BANK BRANCH", body: "The applicant may choose any scheduled bank branch or regional rural bank that serves her village." },
  { heading: "13. ONLINE APPLICATION PROCESS", body: "Applications are filed online on the portal and forwarded by the district office to the chosen bank within 15 days." },
  { heading: "14. GRIEVANCE REDRESSAL", body: "Complaints about delays can be lodged with the district grievance officer, who must reply within 30 days." },
  { heading: "15. SPECIAL PROVISIONS FOR WOMEN", body: "Women entrepreneurs receive priority in sanction and a dedicated helpdesk at every district office." },
];

export function writeTestPdf(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "taiyaar-schemes-"));
  const file = path.join(dir, "test_scheme.pdf");
  const doc = new PDFDocument({ size: "A4", margin: 50 });
  doc.pipe(fs.createWriteStream(file));
  doc.fontSize(14).text("TEST FIXTURE - fictional scheme, not an official document");
  doc.moveDown();
  TEST_SECTIONS.forEach((s, i) => {
    if (i > 0 && i % 5 === 0) doc.addPage(); // 3 pages: sections 1-5, 6-10, 11-15
    doc.fontSize(12).text(s.heading);
    doc.fontSize(11).text(s.body);
    doc.moveDown();
  });
  doc.end();
  return file;
}

export async function writeTestPdfReady(): Promise<string> {
  const file = writeTestPdf();
  for (let i = 0; i < 50 && (!fs.existsSync(file) || fs.statSync(file).size < 500); i++) await new Promise((r) => setTimeout(r, 50));
  await new Promise((r) => setTimeout(r, 100));
  return file;
}
