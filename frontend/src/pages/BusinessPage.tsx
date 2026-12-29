/** Know your business: engine figures, verdict, stress tests, plan choice, quotation check, downloads. */
import { useState, useRef } from "react";
import { PlayButton } from "../components/PlayButton";
import { Button, Card, LoadError, Loading, NeedsRegistration, Notice, PageTitle, SimulatedBadge } from "../components/ui";
import { api, ApiError, download } from "../lib/api";
import { day, inr, inrP, num } from "../lib/format";
import { type StringKey, useI18n } from "../lib/i18n";
import { useSession } from "../lib/session";
import type { Comparison, ProjectView } from "../lib/types";
import { selectOnFocus } from "../lib/selectOnFocus";
import { shrinkPhoto } from "../lib/photo";
import { useLoad } from "../lib/useLoad";
import { headlineKind, unitFor, verdictHeadline } from "../lib/verdict";

function Figures({ p }: { p: ProjectView }) {
  const { t, lang } = useI18n();
  const f = p.facts;
  const perDay = (n: number | null) => (n === null ? "-" : t("facts.unitsADay", { n: num(n), unit: unitFor(p, n, lang) }));
  const canPay = t(f.instalmentComfort === "short" ? "facts.payNo" : f.instalmentComfort === "comfortable" ? "facts.payComfortably" : "facts.payTight");
  const rows: Array<[string, string]> = [
    [t("facts.projectCost"), inr(f.projectCost)],
    [t("facts.machines"), inr(f.capex)],
    [t("facts.workingCapital"), inr(f.workingCapital)],
    [t("facts.ownContribution"), inr(f.ownContribution)],
    [t("facts.loan"), inr(f.loan)],
    ...(f.subsidy > 0
      ? ([
          [t("facts.subsidy", { years: f.subsidyLockInYears }), inr(f.subsidy)],
          [t("facts.effectiveLoan"), inr(f.effectiveLoan)],
        ] as Array<[string, string]>)
      : []),
    [t("facts.emi"), `${inr(f.emi)} ${t("facts.perMonth")}`],
    [t("facts.terms"), t("facts.termsValue", { rate: f.interestPct, months: f.tenureMonths, mor: f.moratoriumMonths })],
    [t("facts.monthlySurplus"), inr(f.monthlySurplus)],
    [t("facts.canPay"), canPay],
    [t("facts.breakEven"), perDay(f.breakEvenUnitsPerDay)],
    [t("facts.dailySales"), perDay(f.unitsNeededPerDay)],
    [t("facts.expectedSales"), perDay(f.unitsPerDay)],
  ];
  return (
    <>
      <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-x-8" data-testid="figures">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 border-b border-ink/10 py-2">
            <dt className="text-ink/80">{k}</dt>
            <dd className="text-right font-bold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {p.rampUp && p.rampUp.length >= 2 && (
        <p className="mt-2 text-sm text-ink/70">{t("biz.ramp", { first: Math.round(p.rampUp[0] * 100), second: Math.round(p.rampUp[1] * 100) })}</p>
      )}
      {f.workingCapitalHigh && (
        <div className="mt-3" data-testid="wc-note">
          <Notice kind="warn">{f.workingCapitalMaxPct ? t("biz.wcLimit", { max: f.workingCapitalMaxPct, over: inr(f.workingCapitalOver ?? 0) }) : t("biz.wcNote", { pct: f.workingCapitalPct })}</Notice>
        </div>
      )}
    </>
  );
}

interface SavedQuote {
  id: string;
  extraction: { vendorName: string | null; date: string | null };
  sample: boolean;
  manual: boolean;
}
interface QuoteOverview {
  quotations: SavedQuote[];
  combined: Comparison;
}
interface PlanSample {
  id: string;
  titleHi: string;
  titleEn: string;
  image: string;
}

/** E19: plan vs quotation, one row per planned item (the lowest quote across all her quotations, and which shop). */
function QuoteTable({ c }: { c: Comparison }) {
  const { t, pick } = useI18n();
  const quoted = c.matches.reduce((a, m) => a + (m.quoteP ?? 0), 0);
  return (
    <div>
      <table className="w-full text-left text-base">
        <thead>
          <tr className="border-b-2 border-ink/20">
            <th className="py-2 pr-2">{t("quote.colItem")}</th>
            <th className="py-2 pr-2 text-right">{t("quote.colPlan")}</th>
            <th className="py-2 pr-2 text-right">{t("quote.colQuote")}</th>
            <th className="hidden py-2 sm:table-cell">{t("quote.colShop")}</th>
          </tr>
        </thead>
        <tbody>
          {c.matches.map((m, i) => {
            const diff = m.quoteP === null ? 0 : m.quoteP - m.planP;
            return (
              <tr key={i} className="border-b border-ink/10">
                <td className="py-2 pr-2">{pick(m.planItemHi, m.planItem)}</td>
                <td className="py-2 pr-2 text-right">{inrP(m.planP)}</td>
                <td className={`py-2 pr-2 text-right font-semibold ${m.quoteP === null ? "text-risk" : diff > m.planP * 0.05 ? "text-warn" : ""}`}>
                  {m.quoteP === null ? t("quote.notQuoted") : inrP(m.quoteP)}
                  {/* phone: the shop goes under the price, so the table never needs sideways scrolling */}
                  {m.source && <span className="block text-sm font-normal text-ink/70 sm:hidden">{m.source}</span>}
                </td>
                <td className="hidden py-2 sm:table-cell">{m.source ?? ""}</td>
              </tr>
            );
          })}
          <tr className="font-bold">
            <td className="py-2 pr-2">{t("quote.total")}</td>
            <td className="py-2 pr-2 text-right">{inrP(c.planTotalP)}</td>
            <td className="py-2 pr-2 text-right">{inrP(quoted)}</td>
            <td />
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function Quotation({ p }: { p: ProjectView }) {
  const { t, lang, pick } = useI18n();
  const { fid, config } = useSession();
  const [amounts, setAmounts] = useState<Record<number, string>>({});
  const [vendor, setVendor] = useState("");
  const [date, setDate] = useState("");
  const [view, setView] = useState<QuoteOverview | null>(null);
  const [lastSample, setLastSample] = useState<PlanSample | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const loaded = useLoad<QuoteOverview>(`/api/quotation/${fid}`, { sameInAllLanguages: true });
  const samples = useLoad<{ samples: PlanSample[] }>(`/api/quotation/${fid}/samples`, { sameInAllLanguages: true });
  const shown = view ?? loaded.data ?? null;

  const vendorBox = useRef<HTMLInputElement | null>(null);
  const ERR: Record<string, StringKey> = {
    photo_not_supported: "quote.photoOff",
    unsupported_image: "quote.badImage",
    photo_busy: "quote.photoBusy",
    file_too_large: "quote.tooLarge",
    no_amounts: "quote.noAmounts",
  };
  /** Returns false if it failed. Her entries are kept either way (E19). */
  const run = async (fn: () => Promise<QuoteOverview>): Promise<boolean> => {
    setBusy(true);
    setErr("");
    try {
      setView(await fn());
      return true;
    } catch (e) {
      const key = e instanceof ApiError ? ERR[e.code] : undefined;
      setErr(t(key ?? "common.sendFailed"));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const manual = async () => {
    setLastSample(null);
    await run(() =>
      api.post(`/api/quotation/${fid}/manual`, {
        vendorName: vendor.trim() || null,
        date: date.trim() || null,
        printedTotal: null,
        // E21: an empty box is fine: that item is not on this quotation
        items: p.capexItems.map((it, i) => {
          const n = Number((amounts[i] ?? "").replace(/[,\s₹]/g, ""));
          return { name: it.name, amount: amounts[i]?.trim() && Number.isFinite(n) ? n : null };
        }),
      }),
    );
  };
  const another = () => {
    setAmounts({});
    setVendor("");
    setDate("");
    vendorBox.current?.focus();
  };
  const photo = (file: File) => {
    setLastSample(null);
    return run(async () => {
      const form = new FormData();
      form.append("photo", await shrinkPhoto(file), "quotation.jpg");
      return api.upload(`/api/quotation/${fid}`, form);
    });
  };
  const sample = (s: PlanSample) => {
    setLastSample(s);
    return run(() => api.post(`/api/quotation/${fid}/sample/${s.id}`));
  };
  const remove = (id: string) => run(() => api.del(`/api/quotation/${fid}/${id}`));

  const list = shown?.quotations ?? [];
  const c = shown?.combined;
  const inputCls = "min-h-12 rounded-xl border-2 border-ink/40 px-3 text-lg";
  return (
    <Card title={t("quote.title")} testId="quotation">
      <p className="mb-3">{t("quote.intro")}</p>
      {config.quotationPhotoEnabled ? (
        <label className="mb-4 flex min-h-12 cursor-pointer items-center justify-center rounded-xl border-2 border-brand px-4 text-lg font-bold text-brand focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-blue-700">
          {busy ? t("common.loading") : t("quote.photoButton")}
          <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="sr-only" disabled={busy} onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = ""; // so the same photo can be chosen again
            if (file) void photo(file);
          }} />
        </label>
      ) : (
        <Notice kind="info">{t("quote.photoOff")}</Notice>
      )}
      <form
        className="mt-3 flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void manual();
        }}
      >
        <h3 className="font-bold">{t("quote.manualTitle")}</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="font-semibold">{t("quote.vendor")}</span>
            <input ref={vendorBox} className={inputCls} value={vendor} onChange={(e) => setVendor(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-semibold">{t("quote.date")}</span>
            <input type="date" className={inputCls} value={date} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>
        {p.capexItems.map((it, i) => (
          <label key={i} className="grid grid-cols-1 items-center gap-1 sm:grid-cols-[1fr_12rem]">
            <span>
              {pick(it.labelHi ?? it.name, it.name)} <span className="text-sm text-ink/60">{`(${t("quote.planned")}: ${inr(it.amount)})`}</span>
            </span>
            <input
              inputMode="numeric"
              aria-label={`${pick(it.labelHi ?? it.name, it.name)}: ${t("quote.quotedAmount")}`}
              placeholder={t("quote.amountPlaceholder")}
              className={inputCls}
              {...selectOnFocus}
              value={amounts[i] ?? ""}
              onChange={(e) => setAmounts({ ...amounts, [i]: e.target.value })}
            />
          </label>
        ))}
        <p className="text-sm text-ink/70">{t("quote.emptyMeansMissing")}</p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="submit" disabled={busy} className="flex-1">
            {t("quote.check")}
          </Button>
          {list.length > 0 && (
            <Button variant="secondary" disabled={busy} onClick={another}>
              {t("quote.another")}
            </Button>
          )}
        </div>
      </form>
      {samples.data && (
        <div className="mt-4 flex flex-col gap-2">
          <span className="text-sm">{t("quote.trySample")}</span>
          <div className="flex flex-wrap gap-2">
            {samples.data.samples.map((s) => (
              <Button key={s.id} variant="secondary" disabled={busy} onClick={() => void sample(s)}>
                {pick(s.titleHi, s.titleEn)}
              </Button>
            ))}
          </div>
        </div>
      )}
      {err && (
        <p className="mt-2 font-semibold text-risk" role="alert">
          {err}
        </p>
      )}
      {lastSample && (
        <figure className="mt-3">
          <img src={lastSample.image} alt={pick(lastSample.titleHi, lastSample.titleEn)} className="max-h-96 rounded-xl border border-ink/20" />
          <figcaption className="text-sm text-ink/70">{t("quote.sampleBadge")}</figcaption>
        </figure>
      )}
      {list.length > 0 && (
        <div className="mt-4">
          <h3 className="font-bold">{t("quote.yours", { n: list.length })}</h3>
          <ul className="mt-2 flex flex-col gap-2" data-testid="quote-list">
            {list.map((q, i) => (
              <li key={q.id} className="flex items-center justify-between gap-2 rounded-xl bg-paper p-2">
                <span>
                  {q.extraction.vendorName || t("quote.unnamed", { n: i + 1 })}
                  {q.extraction.date && <span className="text-sm text-ink/70">{` · ${day(q.extraction.date, lang)}`}</span>}
                  {q.sample && <span className="ml-2 text-sm font-semibold text-warn">{t("quote.sampleBadge")}</span>}
                </span>
                <Button variant="secondary" disabled={busy} className="min-h-11 px-3 text-base" aria-label={t("quote.remove", { name: q.extraction.vendorName || t("quote.unnamed", { n: i + 1 }) })} onClick={() => void remove(q.id)}>
                  ✕
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {c && list.length > 0 && (
        <div className="mt-4 flex flex-col gap-3" data-testid="quote-result" lang={lang}>
          {list.some((q) => q.sample) && <SimulatedBadge label={t("quote.sampleBadge")} />}
          <Notice kind={c.status === "ok" ? "ok" : c.status === "unreadable" ? "warn" : "risk"}>
            <p className="font-bold">{t(`quote.status.${c.status}` as StringKey)}</p>
          </Notice>
          {c.matches.length > 0 && <QuoteTable c={c} />}
          {c.findings.length > 0 && (
            <ul className="flex flex-col gap-2">
              {c.findings.map((fd, i) => (
                <li key={i} className="rounded-xl bg-paper p-2">
                  <span className="font-semibold">{t(`quote.sev.${fd.severity}` as StringKey)}: </span>
                  {pick(fd.messageHi, fd.messageEn)}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  );
}

function Downloads({ p }: { p: ProjectView }) {
  const { t, lang } = useI18n();
  const { fid } = useSession();
  const [err, setErr] = useState("");
  const summary = useLoad<{ text: string }>(`/api/outputs/${fid}/summary`);
  const [busy, setBusy] = useState("");
  const get = async (file: string, name: string) => {
    setBusy(file);
    setErr("");
    try {
      await download(`/api/outputs/${fid}/${file}`, `taiyaar-${name}-${lang}.pdf`);
    } catch {
      setErr(t("common.loadFailed"));
    } finally {
      setBusy("");
    }
  };
  return (
    <Card title={t("biz.downloads")} testId="downloads">
      {p.isSample && <SimulatedBadge />}
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <Button disabled={busy !== ""} onClick={() => void get("report.pdf", "project-report")}>
          {busy === "report.pdf" ? t("biz.preparing") : t("biz.report")}
        </Button>
        <Button variant="secondary" disabled={busy !== ""} onClick={() => void get("brief.pdf", "handover-brief")}>
          {busy === "brief.pdf" ? t("biz.preparing") : t("biz.brief")}
        </Button>
      </div>
      <p className="mt-2 text-sm text-ink/70">{t("biz.pdfNote")}</p>
      {err && <p className="font-semibold text-risk" role="alert">{err}</p>}
      {summary.data && (
        <div className="mt-4">
          <h3 className="font-bold">{t("biz.summary")}</h3>
          <p className="mt-1">{summary.data.text}</p>
          <div className="mt-2">
            <PlayButton text={summary.data.text} />
          </div>
        </div>
      )}
    </Card>
  );
}

export function BusinessPage() {
  const { t, pick } = useI18n();
  const { fid, me, refresh } = useSession();
  const { data: p, error, reload } = useLoad<ProjectView>(me?.registered ? `/api/project/${fid}` : null);
  const [choosing, setChoosing] = useState(false);
  const [planFailed, setPlanFailed] = useState(false);
  if (!me?.registered) return <NeedsRegistration />;
  if (error) return <LoadError onRetry={reload} />;
  if (!p) return <Loading />;
  const f = p.facts;
  const choose = async (plan: "full" | "suggested") => {
    setChoosing(true);
    setPlanFailed(false);
    try {
      await api.post(`/api/project/${fid}/plan`, { plan });
      await refresh(); // the project on this page is loaded again too
    } catch {
      setPlanFailed(true);
    } finally {
      setChoosing(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <PageTitle sub={t("biz.sub")}>{t("nav.business")}</PageTitle>
      <Card testId="biz-verdict">
        <Notice kind={headlineKind(p.verdict, f.risks ?? [])}>
          <p className="text-xl font-bold" data-testid="biz-headline">{t(verdictHeadline(p.verdict, f.risks ?? []))}</p>
        </Notice>
        <p className="mt-3 text-lg">{p.explanation}</p>
        <div className="mt-2">
          <PlayButton text={p.explanation} />
        </div>
        {p.hasSuggested && (
          <div className="mt-4 flex flex-col gap-2">
            <p className="font-semibold">{t("biz.planChoice", { full: inr(f.fullLoan) })}</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Button variant={p.plan === "suggested" ? "primary" : "secondary"} aria-pressed={p.plan === "suggested"} disabled={choosing} onClick={() => void choose("suggested")}>
                {t("biz.planSmaller")}
              </Button>
              <Button variant={p.plan === "full" ? "primary" : "secondary"} aria-pressed={p.plan === "full"} disabled={choosing} onClick={() => void choose("full")}>
                {t("biz.planFull")}
              </Button>
            </div>
            {planFailed && (
              <p className="font-semibold text-risk" role="alert">
                {t("common.loadFailed")}
              </p>
            )}
          </div>
        )}
      </Card>
      <Card title={t("biz.figures")}>
        <Figures p={p} />
      </Card>
      {f.reasons.length > 0 && (
        <Card title={t("biz.reasons")}>
          <ul className="flex flex-col gap-3">
            {f.reasons.map((r) => (
              <li key={r.code} className="rounded-xl bg-paper p-3">
                <p className="font-semibold">{pick(r.textHi, r.textEn)}</p>
                <p className="mt-1">{`${t("biz.whatToDo")}: ${pick(r.fixHi, r.fixEn)}`}</p>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card title={t("biz.stress")} testId="stress">
        <ul className="flex flex-col gap-3">
          <li className="flex items-start gap-2">
            <span aria-hidden>{f.stressCoversEmi ? "✔" : "✖"}</span>
            <span>{f.stressCoversEmi ? t("biz.stressSalesOk", { pct: f.salesDropPct }) : t("biz.stressSalesBad", { pct: f.salesDropPct, short: inr(f.stressShortfall) })}</span>
          </li>
          <li className="flex items-start gap-2">
            <span aria-hidden>{f.delayCanPay ? "✔" : "✖"}</span>
            <span>
              {t(f.delayCanPay ? (f.delayInterestOnly ? "biz.stressDelayOk" : "biz.stressDelayOkFull") : "biz.stressDelayBad", {
                months: f.delayMonths,
                due: inr(f.delayDue),
                total: inr(f.workingCapital),
                kept: inr(f.delayKeptForMaterial),
                buffer: inr(f.delayBuffer),
              })}
            </span>
          </li>
        </ul>
      </Card>
      <Quotation p={p} />
      <Downloads p={p} />
      <p className="text-sm text-ink/60">{t("biz.footnote")}</p>
    </div>
  );
}
