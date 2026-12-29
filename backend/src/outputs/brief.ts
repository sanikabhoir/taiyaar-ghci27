/**
 * One-page handover brief (Hindi or English) for a helper or the bank officer: who she is, the ask, the key
 * engine numbers, readiness, open risks, documents, quotation and rehearsal status. Must fit on one page.
 */
import type { ProjectFileDoc } from "../db/repositories.js";
import { MUDRA_CATEGORY_LABEL } from "../engine/eligibility.js";
import { groupIndian, round1 } from "../engine/money.js";
import type { Comparison } from "../quotation/types.js";
import { buildChecklist, buildTodo } from "../services/checklist.js";
import { schemeNotice } from "../services/schemeStatus.js";
import { BUSINESS_LABEL, chosenEvaluation, keyFacts, SCHEME_LABEL, SCHEME_LABEL_HI } from "./facts.js";
import { contentWidth, FONT, footers, newDoc, pdfText, sampleBanner, table, toBuffer } from "./pdf.js";
import { DISCLAIMER, formatDate, type ReportOptions, rsP } from "./report.js";

const rs = (rupees: number) => `₹${groupIndian(rupees)}`;

export interface BriefExtras {
  quotation?: { comparison: Comparison; sample: boolean } | null;
  rehearsal?: { answered: number; total: number; clear: number; needsDetail: number; risky: number; tips: string[] } | null;
}

const T = {
  en: {
    title: (n: string) => `Handover brief: ${n}`,
    applicant: "Applicant",
    rural: "rural",
    urban: "urban",
    age: (n: number) => `age ${n}`,
    readiness: "Readiness (Taiyaar engine)",
    verdict: {
      READY: "READY - plan passes all readiness checks",
      READY_WITH_RISK: "READY, WITH ONE RISK - see the open points",
      READY_WITH_SMALLER_LOAN: "READY WITH A SMALLER LOAN - the full loan fails a check; a smaller plan passes",
      NOT_YET: "NOT YET - the plan does not pass the readiness checks",
    },
    smaller: (full: string, chose: boolean, small: string) => `Full plan loan ${full}; ${chose ? "she chose" : "suggested"} smaller loan ${small}.`,
    head: ["Key figure", "Value", "Key figure", "Value"],
    projectCost: "Project cost",
    emi: "EMI (after moratorium)",
    own: "Own contribution",
    tenure: "Tenure / moratorium",
    months: (a: number, b: number) => `${a} / ${b} months`,
    subsidy: "Subsidy (held by bank)",
    effective: (y: number) => `Loan after subsidy adjustment (yr ${y}, info)`,
    dscr: "DSCR min / avg",
    loan: "Bank loan",
    units: "Units/day: expected / break-even",
    salesLower: (p: number) => `Sales ${p}% lower`,
    covered: "EMI covered",
    short: (s: string) => `short ${s}/month`,
    delay: (m: number) => `${m}-month delay`,
    bufOk: "buffer covers it",
    bufShort: "buffer runs short",
    whyFails: "Why the full plan fails (from the engine)",
    open: "Open points (from the engine)",
    fix: "Fix",
    none: "- None. All readiness checks pass.",
    edp: (c: string) => `- EDP training required (${c} course) before disbursement.`,
    edpOptional: "- EDP training is not compulsory for a project of this size, but the certificate may be asked for with the subsidy.",
    wc: (max: number, over: string) => `- Working capital is ${over} above the PMEGP limit of ${max}% of the project cost; the bank may lower it.`,
    closed: (date: string) => `- On ${date} the official PMEGP portal said new applications cannot be submitted for now. Check pmegp.msme.gov.in first.`,
    planB: (loan: string, emi: string) => ` With a Mudra loan the same business needs ${loan} (EMI ${emi}, no subsidy).`,
    edpCourse: { short: "short", long: "long" },
    quotation: "Quotation check",
    notDone: "- Not done yet.",
    sampleQ: "[SAMPLE quotation] ",
    matches: "Matches the plan.",
    issues: (n: number) => `${n} ${n === 1 ? "issue" : "issues"}: `,
    rehearsal: "Bank rehearsal",
    reh: (a: number, t: number, c: number, d: number, r: number) => `- ${a}/${t} questions answered: ${c} clear, ${d} need more detail, ${r} risky.`,
    practise: "Practise:",
    documents: "Documents to carry (confirm the exact list with the DIC / bank)",
    next: "Next steps",
    footer: (s: boolean) => `${s ? "SAMPLE DATA. " : ""}Taiyaar handover brief - one page.`,
  },
  hi: {
    title: (n: string) => `सौंपने के लिए सार: ${n}`,
    applicant: "आवेदक",
    rural: "ग्रामीण",
    urban: "शहरी",
    age: (n: number) => `उम्र ${n}`,
    readiness: "तैयारी (तैयार का हिसाब इंजन)",
    verdict: {
      READY: "तैयार: योजना हर जाँच में सफल है",
      READY_WITH_RISK: "तैयार, पर एक जोखिम है: नीचे खुले मुद्दे देखें",
      READY_WITH_SMALLER_LOAN: "छोटे लोन के साथ तैयार: पूरा लोन एक जाँच में विफल है; छोटी योजना सफल है",
      NOT_YET: "अभी नहीं: योजना तैयारी की जाँच में सफल नहीं है",
    },
    smaller: (full: string, chose: boolean, small: string) => `पूरी योजना का लोन ${full}; ${chose ? "उन्होंने चुना" : "सुझाया गया"} छोटा लोन ${small}।`,
    head: ["मुख्य आँकड़ा", "मान", "मुख्य आँकड़ा", "मान"],
    projectCost: "परियोजना की लागत",
    emi: "EMI (छूट के बाद)",
    own: "अपना हिस्सा",
    tenure: "अवधि / छूट",
    months: (a: number, b: number) => `${a} / ${b} महीने`,
    subsidy: "सरकारी सहायता (बैंक के पास)",
    effective: (y: number) => `सहायता घटने पर लोन (${y} साल बाद, जानकारी)`,
    dscr: "DSCR सबसे कम / औसत",
    loan: "बैंक लोन",
    units: "रोज़ नग: उम्मीद / बराबरी",
    salesLower: (p: number) => `बिक्री ${p}% कम`,
    covered: "EMI भरी जाती है",
    short: (s: string) => `हर महीने ${s} कम`,
    delay: (m: number) => `${m} महीने की देरी`,
    bufOk: "जमा से निकल जाती है",
    bufShort: "जमा कम पड़ती है",
    whyFails: "पूरी योजना क्यों विफल है (इंजन से)",
    open: "खुले मुद्दे (इंजन से)",
    fix: "उपाय",
    none: "- कोई नहीं। सारी जाँचें सफल हैं।",
    edp: (c: string) => `- लोन मिलने से पहले EDP प्रशिक्षण ज़रूरी (${c} कोर्स)।`,
    edpOptional: "- इस आकार की परियोजना में EDP प्रशिक्षण अनिवार्य नहीं है, पर सब्सिडी के लिए प्रमाण पत्र माँगा जा सकता है।",
    wc: (max: number, over: string) => `- चालू ख़र्च का पैसा PMEGP की सीमा (लागत का ${max}%) से ${over} ज़्यादा है; बैंक इसे कम कर सकता है।`,
    closed: (date: string) => `- ${date} को PMEGP की सरकारी वेबसाइट पर लिखा था कि अभी नए आवेदन जमा नहीं हो सकते। पहले वेबसाइट या DIC से जाँच लें।`,
    planB: (loan: string, emi: string) => ` मुद्रा लोन से इसी कारोबार के लिए ${loan} चाहिए (किस्त ${emi}, सरकारी सहायता नहीं)।`,
    edpCourse: { short: "छोटा", long: "लंबा" },
    quotation: "कोटेशन की जाँच",
    notDone: "- अभी नहीं की गई।",
    sampleQ: "[नमूना कोटेशन] ",
    matches: "योजना से मेल खाता है।",
    issues: (n: number) => `${n} ${n === 1 ? "कमी" : "कमियाँ"}: `,
    rehearsal: "बैंक की तैयारी",
    reh: (a: number, t: number, c: number, d: number, r: number) => `- ${a}/${t} सवालों के जवाब: ${c} साफ़, ${d} में और जानकारी चाहिए, ${r} जोखिम वाले।`,
    practise: "अभ्यास करें:",
    documents: "साथ ले जाने वाले कागज़ (पक्की सूची DIC या बैंक से पूछें)",
    next: "आगे के काम",
    footer: (s: boolean) => `${s ? "नमूना डेटा। " : ""}तैयार: एक पन्ने का सार।`,
  },
};

export async function handoverBriefPdf(file: ProjectFileDoc, opts: ReportOptions, extras: BriefExtras = {}): Promise<Buffer> {
  const lang = opts.lang;
  const t = T[lang];
  const doc = newDoc();
  const ev = chosenEvaluation(file);
  const p = ev.plan;
  const input = file.input;
  const r = file.result;
  if (opts.isSample) sampleBanner(doc, lang);
  const W = contentWidth(doc);
  const small = (s: string, size = 8.5, bold = false) =>
    doc.font(bold ? FONT.bold : FONT.regular).fontSize(size).fillColor("#111").text(pdfText(s), { width: W });

  const scheme = lang === "hi" ? SCHEME_LABEL_HI[input.scheme] : SCHEME_LABEL[input.scheme];
  const cat = p.mudraCategory ? ` (${MUDRA_CATEGORY_LABEL[p.mudraCategory]?.[lang] ?? p.mudraCategory})` : "";
  doc.font(FONT.bold).fontSize(16).fillColor("#5e1032").text(t.title(file.profile.name || t.applicant));
  small(
    `${BUSINESS_LABEL[input.businessType][lang]} - ${scheme}${cat} - ${input.area === "rural" ? t.rural : t.urban} - ${t.age(input.age)} - ${formatDate(opts.generatedAt, lang)}`,
    9,
  );
  doc.moveDown(0.4);
  const risks = keyFacts(file).risks;
  const verdict = r.verdict === "READY" && risks.length ? "READY_WITH_RISK" : r.verdict;
  const verdictColor = verdict === "READY" ? "#14532d" : r.verdict === "NOT_YET" ? "#991b1b" : "#7c2d12";
  doc.font(FONT.bold).fontSize(11).fillColor(verdictColor).text(`${t.readiness}: ${t.verdict[verdict]}`, { width: W });
  if (r.verdict === "READY_WITH_SMALLER_LOAN") small(t.smaller(rsP(r.full.plan.means.loanP), file.plan === "suggested", rsP(r.suggested?.plan.means.loanP ?? 0)), 9);
  doc.moveDown(0.3);

  table(
    doc,
    t.head,
    [
      [t.projectCost, rsP(p.means.projectCostP), t.emi, rsP(p.emiP)],
      [t.own, rsP(p.means.ownContributionP), t.tenure, t.months(p.tenureMonths, p.moratoriumMonths)],
      [t.subsidy, rsP(p.means.subsidyP), t.dscr, `${p.dscrMin?.toFixed(2) ?? "-"} / ${p.dscrAvg?.toFixed(2) ?? "-"}`],
      [t.loan, rsP(p.means.loanP), t.units, `${round1(p.unitsPerDay)} / ${p.breakEvenUnitsPerDay === null ? "-" : round1(p.breakEvenUnitsPerDay)}`],
      ...(p.means.subsidyP > 0 ? [[t.effective(p.means.subsidyLockInYears), rsP(p.means.effectiveLoanAfterSubsidyP), "", ""]] : []),
      [
        t.salesLower(Math.round(ev.stressSales.salesDrop * 100)),
        ev.stressSales.coversEmi ? t.covered : t.short(rsP(ev.stressSales.monthlyShortfallP)),
        t.delay(ev.stressDelay.delayMonths),
        ev.stressDelay.canPay ? t.bufOk : t.bufShort,
      ],
    ],
    [0.22, 0.22, 0.3, 0.26],
    { size: 8.5 },
  );

  small(r.verdict === "READY_WITH_SMALLER_LOAN" ? t.whyFails : t.open, 10, true);
  const points = [
    ...ev.eligibility.filter((c) => !c.passed).map((c) => (lang === "hi" ? c.messageHi : c.messageEn)),
    ...r.reasons.slice(0, 3).map((x) => (lang === "hi" ? `${x.textHi} ${t.fix}: ${x.fixHi}` : `${x.textEn} ${t.fix}: ${x.fixEn}`)),
    ...(r.verdict === "READY" ? risks : []).map((x) => (lang === "hi" ? `${x.textHi} ${t.fix}: ${x.fixHi}` : `${x.textEn} ${t.fix}: ${x.fixEn}`)),
    ...r.benchmarkFlags.slice(0, 2).map((b) => (lang === "hi" ? b.messageHi : b.messageEn)),
  ];
  small(points.length ? points.map((x) => `- ${x}`).join("\n") : t.none);
  if (r.edpTraining) small(r.edpTraining.required ? t.edp(t.edpCourse[r.edpTraining.course]) : t.edpOptional);
  if (p.workingCapitalLimit?.overP) small(t.wc(Math.round(p.workingCapitalLimit.maxShare * 100), rsP(p.workingCapitalLimit.overP)));
  const notice = schemeNotice(input);
  if (notice) small(t.closed(formatDate(new Date(notice.checkedOn), lang)) + (notice.mudra ? t.planB(rs(notice.mudra.loan), rs(notice.mudra.emi)) : ""));
  doc.moveDown(0.4);

  small(t.quotation, 10, true);
  const q = extras.quotation;
  const issues = q ? q.comparison.findings.filter((f) => f.severity !== "info") : [];
  small(
    !q
      ? t.notDone
      : `- ${q.sample ? t.sampleQ : ""}${q.comparison.status === "ok" ? t.matches : t.issues(issues.length)}` +
          issues
            .slice(0, 3)
            .map((f) => (lang === "hi" ? f.messageHi : f.messageEn))
            .join(" "),
  );
  doc.moveDown(0.3);
  small(t.rehearsal, 10, true);
  const h = extras.rehearsal;
  small(!h ? t.notDone : t.reh(h.answered, h.total, h.clear, h.needsDetail, h.risky) + (h.tips.length ? ` ${t.practise} ${h.tips.slice(0, 2).join(" ")}` : ""));
  doc.moveDown(0.3);

  small(t.documents, 10, true);
  small(buildChecklist(input, r).map((d) => (lang === "hi" ? d.hi : d.en)).join("; ") + (lang === "hi" ? "।" : "."));
  doc.moveDown(0.3);
  small(t.next, 10, true);
  small(
    buildTodo(input, r)
      .map((s, i) => `${i + 1}. ${lang === "hi" ? s.whereHi : s.whereEn}`)
      .join("   "),
  );
  doc.moveDown(0.4);
  doc.font(FONT.regular).fontSize(7.5).fillColor("#555").text(DISCLAIMER[lang], { width: W });
  footers(doc, t.footer(opts.isSample), lang);
  return toBuffer(doc);
}
