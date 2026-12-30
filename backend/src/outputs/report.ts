/**
 * Project report (pdfkit) in Hindi or English. Every figure is formatted from the engine result
 * (paise -> rupees, ratios to 2 decimals); nothing is calculated here.
 */
import { getConfig } from "../config/schemes.js";
import type { ProjectFileDoc } from "../db/repositories.js";
import { MUDRA_CATEGORY_LABEL } from "../engine/eligibility.js";
import { groupIndian, round1, round2, toRupees } from "../engine/money.js";
import type { Lang } from "../lib/lang.js";
import { BUSINESS_LABEL, chosenEvaluation, SCHEME_LABEL, SCHEME_LABEL_HI } from "./facts.js";
import { type Doc, FONT, footers, heading, newDoc, para, sampleBanner, table, toBuffer } from "./pdf.js";

export const rsP = (p: number) => `₹${groupIndian(toRupees(p))}`;
type WcMonths = { rawMaterial: number; fixedCosts: number };
const ratio = (x: number | null) => (x === null ? "-" : round2(x).toFixed(2));
const pct = (x: number) => `${round2(x * 100)}%`;

export const DISCLAIMER = {
  en:
    "Prepared with Taiyaar (prototype). Figures are computed by the Taiyaar finance engine from the applicant's answers. " +
    "PMEGP and Mudra rules were verified against the official documents on 30 December 2026. The interest rate, loan period and other planning assumptions are estimates. The bank and DIC make the final decision.",
  hi:
    "तैयार (प्रोटोटाइप) से बनाई गई। सारे आँकड़े आवेदक के जवाबों से तैयार के हिसाब इंजन ने निकाले हैं। PMEGP और मुद्रा के नियम " +
    "30 दिसंबर 2026 को सरकारी दस्तावेज़ों से जाँचे गए हैं। ब्याज दर, लोन की अवधि और बाक़ी अनुमान सिर्फ़ अंदाज़ा हैं। आख़िरी फ़ैसला बैंक और DIC का होगा।",
} as const;

export interface ReportOptions {
  isSample: boolean;
  generatedAt: Date;
  lang: Lang;
}

export const formatDate = (d: Date, lang: Lang = "en") =>
  d.toLocaleDateString(lang === "hi" ? "hi-IN" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata", numberingSystem: "latn" });

const KIND = {
  en: { machine: "machine", equipment: "equipment", furniture: "furniture", installation: "installation", other: "other" },
  hi: { machine: "मशीन", equipment: "उपकरण", furniture: "फ़र्नीचर", installation: "फ़िटिंग", other: "अन्य" },
} as const;

const monthsEn = (n: number) => `${n} ${n === 1 ? "month" : "months"}`;

const L = {
  en: {
    title: "Project Report",
    applicant: "Applicant",
    applicantFallback: "Applicant",
    scheme: "Scheme",
    location: "Location",
    rural: "Rural",
    urban: "Urban",
    projectCost: "Project cost",
    loanRequested: "Bank loan requested",
    date: "Date",
    smaller: (scale: string, loan: string, full: string) =>
      `This report uses the smaller plan suggested by the readiness check: equipment at ${scale}% of the original list, bank loan ${loan} instead of ${full}.`,
    s1: "1. Applicant and business profile",
    item: "Item",
    details: "Details",
    age: "Age",
    years: (n: number) => `${n} years`,
    gender: "Gender",
    genders: { female: "Woman", male: "Man", other: "Other" },
    category: "Social category",
    categories: { general: "General", sc: "SC", st: "ST", obc: "OBC", minority: "Minority" },
    special: "Special category (scheme)",
    yes: "Yes",
    no: "No",
    education: "Education",
    business: "Business",
    sectors: { manufacturing: "manufacturing", service: "service" },
    area: "Area",
    existingLoans: "Existing loans",
    loansYes: "Yes (declared)",
    loansNo: "None declared",
    privacy: "No Aadhaar, PAN or bank account numbers are collected or stored by Taiyaar. Identity documents are shown directly to the bank/DIC.",
    s2: "2. Cost of project",
    type: "Type",
    amount: "Amount (₹)",
    workingCapital: (m: WcMonths) => `Working capital (raw material: ${monthsEn(m.rawMaterial)}; fixed costs: ${monthsEn(m.fixedCosts)})`,
    totalProjectCost: "Total project cost",
    s3: "3. Means of finance",
    source: "Source",
    share: "Share",
    own: "Own contribution",
    subsidy: "Margin money (subsidy), held by bank",
    bankLoan: "Bank term loan",
    subsidyNote: (amt: string, years: number, eff: string) =>
      `Margin money (subsidy) of ${amt} is held by the bank for ${years} years and then adjusted against the loan. EMI and DSCR are on the full loan. Effective loan after subsidy adjustment (for information only): ${eff}.`,
    total: "Total",
    terms: (rate: string, tenure: number, mor: number, interestOnly: boolean, emi: string) =>
      `Loan terms: interest ${rate} per year, ${tenure} months, ${mor} months moratorium (${interestOnly ? "interest only" : "none"}). EMI after moratorium: ${emi} per month.`,
    s4: "4. Operating assumptions (monthly)",
    value: "Value",
    ops: [
      "Selling price per unit",
      "Raw material per unit",
      "Contribution per unit",
      "Expected units per day",
      "Capacity (units per day)",
      "Working days per month",
      "Monthly sales",
      "Monthly raw material",
      "Monthly fixed costs (rent, wages, utilities, other)",
      "Monthly household drawings",
      "Monthly surplus before loan payments",
    ],
    capped: "Note: expected sales were above capacity; projections use capacity.",
    s5: "5. Five-year projections (₹)",
    ramp: (r: string) => `Year 1 includes the ramp-up of a new business: ${r} of expected sales in the first months, 100% after.`,
    year: (n: number) => `Year ${n}`,
    rows: ["Sales", "Raw material", "Fixed costs", "Household drawings", "Operating surplus", "Depreciation", "Interest", "Principal repaid", "Tax", "Net profit", "DSCR"],
    s6: "6. Debt service coverage",
    dscr: (min: string, avg: string, tMin: string, tAvg: string) =>
      `DSCR = (operating surplus) / (interest + principal) for each year with loan payments. Minimum DSCR: ${min}; average DSCR: ${avg}. Readiness thresholds used: minimum ${tMin}, average ${tAvg}.`,
    s7: "7. Break-even",
    breakEven: (be: string, both: string, exp: string, cap: string) =>
      `Units per day needed to cover raw material, fixed costs and household drawings: ${be}. Units per day needed to also pay the EMI: ${both}. Expected: ${exp} per day; capacity: ${cap} per day.`,
    s8: "8. Stress tests",
    scenario: "Scenario",
    result: "Result",
    salesLower: (p: string) => `Sales ${p} lower`,
    salesRes: (u: string, s: string, e: string) => `${u} units/day; surplus ${s} vs EMI ${e}`,
    covered: "EMI is still covered",
    short: (s: string, d: string) => `Short by ${s} per month; minimum DSCR ${d}`,
    delayed: (m: number) => `Start delayed ${m} months`,
    delayRes: (due: string, buf: string, io: boolean) =>
      `Rent, utilities and ${io ? "interest-only loan payments (moratorium)" : "EMIs"} due in the delay: ${due}; working capital available (less one month of raw material): ${buf}; then ramp-up months`,
    bufOk: "Buffer covers the delay",
    bufShort: (month: number) => `Money runs short in month ${month}`,
    s9: "9. Assumptions and sources",
    assumption: "Assumption",
    sourceVerified: "Source",
    src: (s: string) => s,
    mudraSubsidySrc: "Mudra FAQ (mudra.org.in), question 19",
    assumptions: ["Interest rate", "Tenure", "Moratorium", "Working capital", "Depreciation (WDV)", "Own contribution", "Subsidy rate"],
    months: (n: number) => `${n} months`,
    monthsOfCosts: (m: WcMonths) => `Raw material ${monthsEn(m.rawMaterial)}, fixed costs ${monthsEn(m.fixedCosts)}`,
    footer: (sample: boolean) => `${sample ? "SAMPLE DATA. " : ""}Taiyaar prototype - figures from the Taiyaar finance engine - see the note on sources.`,
  },
  hi: {
    title: "परियोजना रिपोर्ट",
    applicant: "आवेदक",
    applicantFallback: "आवेदक",
    scheme: "योजना",
    location: "जगह",
    rural: "ग्रामीण",
    urban: "शहरी",
    projectCost: "परियोजना की लागत",
    loanRequested: "माँगा गया बैंक लोन",
    date: "तारीख़",
    smaller: (scale: string, loan: string, full: string) =>
      `यह रिपोर्ट जाँच में सुझाई गई छोटी योजना पर है: सामान मूल सूची का ${scale}%, बैंक लोन ${full} की जगह ${loan}।`,
    s1: "1. आवेदक और कारोबार की जानकारी",
    item: "विषय",
    details: "जानकारी",
    age: "उम्र",
    years: (n: number) => `${n} साल`,
    gender: "लिंग",
    genders: { female: "महिला", male: "पुरुष", other: "अन्य" },
    category: "सामाजिक श्रेणी",
    categories: { general: "सामान्य", sc: "SC", st: "ST", obc: "OBC", minority: "अल्पसंख्यक" },
    special: "योजना की विशेष श्रेणी",
    yes: "हाँ",
    no: "नहीं",
    education: "पढ़ाई",
    business: "कारोबार",
    sectors: { manufacturing: "उत्पादन", service: "सेवा" },
    area: "क्षेत्र",
    existingLoans: "चल रहे लोन",
    loansYes: "हाँ (बताया गया)",
    loansNo: "कोई नहीं बताया गया",
    privacy: "तैयार आधार, पैन या बैंक खाता नंबर न माँगती है, न रखती है। पहचान के कागज़ सीधे बैंक या DIC को दिखाए जाते हैं।",
    s2: "2. परियोजना की लागत",
    type: "प्रकार",
    amount: "रक़म (₹)",
    workingCapital: (m: WcMonths) => `कार्यशील पूँजी (कच्चा माल: ${m.rawMaterial} महीना; पक्का ख़र्च: ${m.fixedCosts} महीना)`,
    totalProjectCost: "परियोजना की कुल लागत",
    s3: "3. पैसे का इंतज़ाम",
    source: "स्रोत",
    share: "हिस्सा",
    own: "आपका अपना हिस्सा",
    subsidy: "सरकारी सहायता (बैंक के पास जमा)",
    bankLoan: "बैंक का लोन",
    subsidyNote: (amt: string, years: number, eff: string) =>
      `${amt} की सरकारी सहायता (मार्जिन मनी) बैंक ${years} साल तक अपने पास रखता है, फिर लोन में से घटाता है। EMI और DSCR पूरे लोन पर हैं। सहायता घटने के बाद लोन (सिर्फ़ जानकारी के लिए): ${eff}।`,
    total: "कुल",
    terms: (rate: string, tenure: number, mor: number, interestOnly: boolean, emi: string) =>
      `लोन की शर्तें: ब्याज ${rate} सालाना, ${tenure} महीने, शुरू के ${mor} महीने ${interestOnly ? "सिर्फ़ ब्याज" : "बिना छूट"}। छूट के बाद EMI: ${emi} हर महीने।`,
    s4: "4. काम के अनुमान (महीने के)",
    value: "मान",
    ops: [
      "एक नग का बिक्री दाम",
      "एक नग का कच्चा माल",
      "एक नग पर बचत",
      "रोज़ की उम्मीद की बिक्री (नग)",
      "रोज़ की क्षमता (नग)",
      "महीने में काम के दिन",
      "महीने की बिक्री",
      "महीने का कच्चा माल",
      "महीने के पक्के ख़र्च (किराया, मज़दूरी, बिजली-पानी, अन्य)",
      "घर ख़र्च के लिए महीने में",
      "लोन की किस्त से पहले महीने की बचत",
    ],
    capped: "ध्यान दें: उम्मीद की बिक्री क्षमता से ज़्यादा थी; अनुमान में क्षमता ली गई है।",
    s5: "5. पाँच साल का अनुमान (₹)",
    ramp: (r: string) => `पहले साल में नए काम की धीमी शुरुआत गिनी गई है: शुरू के महीनों में उम्मीद की बिक्री का ${r}, उसके बाद 100%।`,
    year: (n: number) => `साल ${n}`,
    rows: ["बिक्री", "कच्चा माल", "पक्के ख़र्च", "घर ख़र्च", "काम से बचत", "मूल्य ह्रास", "ब्याज", "मूलधन की वापसी", "कर", "शुद्ध मुनाफ़ा", "DSCR"],
    s6: "6. कर्ज़ चुकाने की क्षमता",
    dscr: (min: string, avg: string, tMin: string, tAvg: string) =>
      `DSCR = काम से बचत / (ब्याज + मूलधन), हर उस साल के लिए जिसमें लोन भरना है। सबसे कम DSCR: ${min}; औसत DSCR: ${avg}। जाँच की सीमा: कम से कम ${tMin}, औसत ${tAvg}।`,
    s7: "7. ख़र्च बराबर होने का बिंदु",
    breakEven: (be: string, both: string, exp: string, cap: string) =>
      `कच्चा माल, पक्के ख़र्च और घर ख़र्च निकालने के लिए रोज़ ${be} नग चाहिए। EMI भी भरने के लिए रोज़ ${both} नग चाहिए। उम्मीद: रोज़ ${exp}; क्षमता: रोज़ ${cap}।`,
    s8: "8. मुश्किल हालात की जाँच",
    scenario: "हालात",
    result: "नतीजा",
    salesLower: (p: string) => `बिक्री ${p} कम`,
    salesRes: (u: string, s: string, e: string) => `रोज़ ${u} नग; बचत ${s}, EMI ${e}`,
    covered: "EMI तब भी भरी जाती है",
    short: (s: string, d: string) => `हर महीने ${s} कम; सबसे कम DSCR ${d}`,
    delayed: (m: number) => `शुरुआत में ${m} महीने की देरी`,
    delayRes: (due: string, buf: string, io: boolean) =>
      `देरी में किराया, बिजली और ${io ? "सिर्फ़ ब्याज की किस्त" : "पूरी किस्तें"}: ${due}; कामकाजी पैसा (एक महीने के कच्चे माल को छोड़कर): ${buf}; फिर धीमी शुरुआत के महीने`,
    bufOk: "जमा रक़म से देरी निकल जाती है",
    bufShort: (month: number) => `महीने ${month} में पैसे कम पड़ते हैं`,
    s9: "9. अनुमान और उनके स्रोत",
    assumption: "अनुमान",
    sourceVerified: "स्रोत",
    src: () => "तैयार का अनुमान; बैंक से पूछ लें",
    mudraSubsidySrc: "मुद्रा की सरकारी वेबसाइट के सवाल-जवाब, सवाल 19",
    assumptions: ["ब्याज दर", "लोन की अवधि", "किस्त की छूट", "कार्यशील पूँजी", "मूल्य ह्रास", "आपका हिस्सा", "सरकारी सहायता की दर"],
    months: (n: number) => `${n} महीने`,
    monthsOfCosts: (m: WcMonths) => `कच्चा माल ${m.rawMaterial} महीना, पक्का ख़र्च ${m.fixedCosts} महीना`,
    footer: (sample: boolean) => `${sample ? "नमूना डेटा। " : ""}तैयार प्रोटोटाइप: आँकड़े तैयार के हिसाब इंजन से।`,
  },
};

export async function projectReportPdf(file: ProjectFileDoc, opts: ReportOptions): Promise<Buffer> {
  const lang = opts.lang;
  const t = L[lang];
  const doc = newDoc();
  const ev = chosenEvaluation(file);
  const p = ev.plan;
  const input = file.input;
  const name = file.profile.name || t.applicantFallback;
  const cfg = getConfig();
  const schemeName = lang === "hi" ? SCHEME_LABEL_HI[input.scheme] : SCHEME_LABEL[input.scheme];
  const category = p.mudraCategory ? ` (${MUDRA_CATEGORY_LABEL[p.mudraCategory]?.[lang] ?? p.mudraCategory})` : "";
  const area = input.area === "rural" ? t.rural : t.urban;
  const wcMonths = p.workingCapitalMonths;
  const itemName = (i: number, fallback: string) => (lang === "hi" ? (input.capexItems[i]?.labelHi ?? fallback) : fallback);

  // cover
  if (opts.isSample) sampleBanner(doc, lang);
  doc.moveDown(6).font(FONT.bold).fontSize(26).fillColor("#5e1032").text(t.title, { align: "center" });
  doc.moveDown(0.5).fontSize(16).fillColor("#111").text(BUSINESS_LABEL[input.businessType][lang], { align: "center" });
  doc.moveDown(2).font(FONT.regular).fontSize(12);
  for (const line of [
    `${t.applicant}: ${name}`,
    `${t.scheme}: ${schemeName}${category}`,
    `${t.location}: ${area}${file.profile.location ? `, ${file.profile.location}` : ""}`,
    `${t.projectCost}: ${rsP(p.means.projectCostP)}    ${t.loanRequested}: ${rsP(p.means.loanP)}`,
    `${t.date}: ${formatDate(opts.generatedAt, lang)}`,
  ])
    doc.text(line, { align: "center" }).moveDown(0.4);
  doc.moveDown(4).fontSize(9).fillColor("#555").text(DISCLAIMER[lang], { align: "center" });
  if (file.plan === "suggested" && file.result.suggested)
    doc
      .moveDown(1)
      .fillColor("#7c2d12")
      .text(t.smaller(String(round1(p.capexScale * 100)), rsP(p.means.loanP), rsP(file.result.full.plan.means.loanP)), { align: "center" });

  // 1. profile
  doc.addPage();
  if (opts.isSample) sampleBanner(doc, lang);
  heading(doc, t.s1);
  table(
    doc,
    [t.item, t.details],
    [
      [t.applicant, name],
      [t.age, t.years(input.age)],
      [t.gender, t.genders[input.gender]],
      [t.category, t.categories[input.socialCategory]],
      [t.special, p.means.specialCategory ? t.yes : t.no],
      [t.education, file.profile.education || "-"],
      [t.business, `${BUSINESS_LABEL[input.businessType][lang]} (${t.sectors[input.sector]})`],
      [t.area, area],
      [t.existingLoans, file.profile.existingLoans ? t.loansYes : t.loansNo],
    ],
    [0.35, 0.65],
  );
  para(doc, t.privacy, 8.5);

  // 2. cost of project
  heading(doc, t.s2);
  table(
    doc,
    [t.item, t.type, t.amount],
    [
      ...p.capexItems.map((c, i) => [itemName(i, c.name), KIND[lang][c.kind as keyof (typeof KIND)["en"]] ?? c.kind, groupIndian(toRupees(c.amountP))]),
      [t.workingCapital(wcMonths), "", groupIndian(toRupees(p.workingCapitalP))],
      [t.totalProjectCost, "", groupIndian(toRupees(p.means.projectCostP))],
    ],
    [0.5, 0.25, 0.25],
    { rightFrom: 2, boldLast: true },
  );

  // 3. means of finance
  heading(doc, t.s3);
  table(
    doc,
    [t.source, t.share, t.amount],
    [
      [t.own, pct(p.means.ownContributionRate), groupIndian(toRupees(p.means.ownContributionP))],
      [t.bankLoan, "", groupIndian(toRupees(p.means.loanP))],
      [t.total, "", groupIndian(toRupees(p.means.projectCostP))],
    ],
    [0.5, 0.2, 0.3],
    { rightFrom: 1, boldLast: true },
  );
  if (p.means.subsidyP > 0) para(doc, t.subsidyNote(`${rsP(p.means.subsidyP)} (${pct(p.means.subsidyRate)})`, p.means.subsidyLockInYears, rsP(p.means.effectiveLoanAfterSubsidyP)), 9);
  para(doc, t.terms(pct(p.interestRatePa), p.tenureMonths, p.moratoriumMonths, p.moratoriumType === "interest_only", rsP(p.emiP)));

  // 4. operations
  heading(doc, t.s4);
  const opsValues = [
    rsP(p.priceP),
    rsP(p.rawMaterialPerUnitP),
    rsP(p.contributionPerUnitP),
    String(round1(p.unitsPerDay)),
    String(round1(p.capacityPerDay)),
    String(p.workingDaysPerMonth),
    rsP(p.revenueMonthlyP),
    rsP(p.variableMonthlyP),
    rsP(p.fixedMonthlyP),
    rsP(p.drawingsMonthlyP),
    rsP(p.operatingProfitMonthlyP),
  ];
  table(doc, [t.item, t.value], t.ops.map((label, i) => [label, opsValues[i]]), [0.65, 0.35], { rightFrom: 1 });
  if (file.result.salesCappedAtCapacity) para(doc, t.capped, 9);

  // 5. projections
  heading(doc, t.s5);
  if (p.rampUp.length) para(doc, t.ramp(p.rampUp.map((r) => pct(r)).join(", ")), 9);
  const ys = p.years;
  const m = (x: number) => groupIndian(toRupees(x));
  const series: Array<(y: (typeof ys)[number]) => string> = [
    (y) => m(y.revenueP),
    (y) => m(y.variableCostP),
    (y) => m(y.fixedCostP),
    (y) => m(y.drawingsP),
    (y) => m(y.operatingProfitP),
    (y) => m(y.depreciationP),
    (y) => m(y.interestP),
    (y) => m(y.principalP),
    (y) => m(y.taxP),
    (y) => m(y.netProfitP),
    (y) => ratio(y.dscr),
  ];
  table(
    doc,
    ["", ...ys.map((y) => t.year(y.year))],
    t.rows.map((label, i) => [label, ...ys.map(series[i])]),
    [0.25, 0.15, 0.15, 0.15, 0.15, 0.15],
    { rightFrom: 1, size: 8.5 },
  );

  // 6. DSCR
  heading(doc, t.s6);
  para(
    doc,
    t.dscr(ratio(p.dscrMin), ratio(p.dscrAvg), cfg.v<number>("verdict_thresholds.min_dscr").toFixed(2), cfg.v<number>("verdict_thresholds.avg_dscr").toFixed(2)),
  );

  // 7. break-even
  heading(doc, t.s7);
  para(
    doc,
    t.breakEven(
      p.breakEvenUnitsPerDay === null ? "-" : String(round1(p.breakEvenUnitsPerDay)),
      p.unitsForCostsAndEmiPerDay === null ? "-" : String(round1(p.unitsForCostsAndEmiPerDay)),
      String(round1(p.unitsPerDay)),
      String(round1(p.capacityPerDay)),
    ),
  );

  // 8. stress tests
  heading(doc, t.s8);
  const ss = ev.stressSales;
  const sd = ev.stressDelay;
  table(
    doc,
    [t.scenario, t.result],
    [
      [t.salesLower(pct(ss.salesDrop)), t.salesRes(String(round1(ss.unitsPerDay)), rsP(ss.operatingProfitMonthlyP), rsP(ss.emiP))],
      ["", ss.coversEmi ? t.covered : t.short(rsP(ss.monthlyShortfallP), ratio(ss.dscrMin))],
      [t.delayed(sd.delayMonths), t.delayRes(rsP(sd.totalDueP), rsP(sd.bufferP), sd.interestOnly)],
      ["", sd.canPay ? t.bufOk : t.bufShort(sd.months.findIndex((m) => m.cashP < 0) + 1)],
    ],
    [0.3, 0.7],
  );

  // 9. assumptions
  // the official document and the page or question (all PMEGP rates of a table share one page)
  const ruleSource = (rate: string) => {
    const at = input.scheme === "pmegp" ? cfg.checked(`pmegp.${rate}`) : null;
    if (!at) return t.src(cfg.source("mudra.own_contribution_rate"));
    return lang === "hi" ? `PMEGP दिशानिर्देश, 7 दिसंबर 2023, पेज ${at.page}` : `PMEGP Guidelines, 7 December 2023, page ${at.page}`;
  };
  heading(doc, t.s9);
  const a = t.assumptions;
  table(
    doc,
    [t.assumption, t.value, t.sourceVerified],
    [
      [a[0], pct(p.interestRatePa), t.src(cfg.source("loan_defaults.interest_rate_pa"))],
      [a[1], t.months(p.tenureMonths), t.src(cfg.source("loan_defaults.tenure_months"))],
      [a[2], t.months(p.moratoriumMonths), t.src(cfg.source("loan_defaults.moratorium_months"))],
      [a[3], t.monthsOfCosts(wcMonths), t.src(cfg.source("operations_defaults.working_capital_months"))],
      [a[4], pct(cfg.v<number>("operations_defaults.depreciation_rate_wdv")), t.src(cfg.source("operations_defaults.depreciation_rate_wdv"))],
      [a[5], pct(p.means.ownContributionRate), ruleSource("own_contribution_rate.special")],
      [a[6], pct(p.means.subsidyRate), input.scheme === "mudra" ? t.mudraSubsidySrc : ruleSource("margin_money_rate.special.rural")],
    ],
    [0.25, 0.2, 0.55],
    { size: 8 },
  );
  para(doc, DISCLAIMER[lang], 8.5);

  footers(doc, t.footer(opts.isSample), lang);
  return toBuffer(doc);
}

export type { Doc };
