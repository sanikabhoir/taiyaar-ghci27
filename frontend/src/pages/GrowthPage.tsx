/** Growth: the engine's monthly and yearly projections as charts, and weekly check-ins against the plan. */
import { useRef, useState } from "react";
import { ColumnChart } from "../components/ColumnChart";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Button, Card, Field, inputClass, LoadError, Loading, NeedsRegistration, Notice, PageTitle, SimulatedBadge } from "../components/ui";
import { api } from "../lib/api";
import { inr, inrP, num } from "../lib/format";
import { type StringKey, useI18n } from "../lib/i18n";
import { useSession } from "../lib/session";
import type { ProjectView } from "../lib/types";
import { selectOnFocus } from "../lib/selectOnFocus";
import { useLoad } from "../lib/useLoad";

interface Growth {
  monthly: Array<{ month: number; sales: number; surplus: number; loanPayment: number; cashAfterLoan: number; cumulativeCash: number }>;
  yearly: Array<{ year: number; sales: number; operatingProfit: number; netProfit: number; debtService: number; dscr: number | null }>;
}
type Status = "above_plan" | "on_track" | "watch" | "at_risk";
interface Week {
  week: number;
  simulated: boolean;
  input: { unitsSold: number; daysWorked: number; problem: string };
  /** expectedUnits = this week's plan in the same unit as unitsSold (planned per day x days worked). */
  result: { status: Status; expectedUnits: number; unitsSold: number; daysWorked: number; projectedMonthlyProfitP: number; emiP: number };
  fix: string;
  repeated: boolean;
  message: string;
}
interface Checkins {
  weeks: Week[];
  /** Plural unit noun in her language ("garments"); unitOne is the singular. */
  unit: string;
  unitOne?: string;
  /** Planned a day in the month of `nextWeek`; the first months are lower than fullPlanPerDay. */
  planPerDay: number;
  planMonth: number;
  fullPlanPerDay: number;
  nextWeek: number;
  maxWeeks: number;
  simulateUpTo: number;
  problems: Array<{ id: string; label: string }>;
}

const STATUS_STYLE: Record<Status, { icon: string; cls: string }> = {
  above_plan: { icon: "▲", cls: "border-ok bg-green-50 text-ok" },
  on_track: { icon: "✔", cls: "border-ok bg-green-50 text-ok" },
  watch: { icon: "!", cls: "border-warn bg-amber-50 text-warn" },
  at_risk: { icon: "✖", cls: "border-risk bg-red-50 text-risk" },
};

export function StatusBadge({ status }: { status: Status }) {
  const { t } = useI18n();
  const s = STATUS_STYLE[status];
  return (
    <span className={`inline-flex items-center gap-1 rounded-lg border-2 px-2 py-0.5 font-bold ${s.cls}`} data-testid="checkin-status">
      <span aria-hidden>{s.icon}</span>
      {t(`status.${status}` as StringKey)}
    </span>
  );
}

function CheckinSection() {
  const { t } = useI18n();
  const { fid } = useSession();
  const { data, error, reload } = useLoad<Checkins>(`/api/checkins/${fid}`);
  const [units, setUnits] = useState("");
  const [days, setDays] = useState("6");
  const [problem, setProblem] = useState("none");
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [sendFailed, setSendFailed] = useState(false);
  const [actFailed, setActFailed] = useState(false);
  const [asking, setAsking] = useState(false);
  const unitsBox = useRef<HTMLInputElement | null>(null);
  if (error) return <LoadError onRetry={reload} />;
  if (!data) return <Loading cards={1} />;
  const finished = data.nextWeek > data.maxWeeks;
  const latest = data.weeks[data.weeks.length - 1];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const u = Number(units);
    const d = Number(days);
    const next: Record<string, string> = {};
    if (!units.trim() || !Number.isInteger(u) || u < 0) next.units = t("form.errNumber");
    if (!Number.isInteger(d) || d < 0 || d > 7) next.days = t("growth.errDays");
    setErrs(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    setSendFailed(false);
    try {
      await api.post(`/api/checkins/${fid}`, { unitsSold: u, daysWorked: d, problem });
      // saved: clear the entry for next week (days worked keeps its usual value)
      setUnits("");
      setProblem("none");
      await reload();
    } catch {
      setSendFailed(true); // not saved: her entries stay
    } finally {
      setBusy(false);
      unitsBox.current?.focus({ preventScroll: true });
    }
  };
  const act = async (path: string, body?: unknown) => {
    setBusy(true);
    setActFailed(false);
    try {
      await api.post(`/api/checkins/${fid}/${path}`, body);
      await reload();
    } catch {
      setActFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={t("growth.checkinsTitle")} testId="checkins">
      <p className="mb-3">{t("growth.checkinsIntro")}</p>
      {latest && (
        <div className="mb-4 flex flex-col gap-2 rounded-xl bg-paper p-3" data-testid="latest-checkin">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold">{t("growth.week", { n: latest.week })}</span>
            <StatusBadge status={latest.result.status} />
            {latest.simulated && <SimulatedBadge />}
          </div>
          <p className="text-lg" data-testid="checkin-message">{latest.message}</p>
          <p data-testid="checkin-fix">
            <span className="font-semibold">{t("growth.fix")}: </span>
            {latest.fix}
          </p>
        </div>
      )}
      {data.weeks.length > 0 && (
        <ColumnChart
          testId="chart-checkins"
          title={t("growth.unitsChart", { unit: data.unit.charAt(0).toUpperCase() + data.unit.slice(1) })}
          data={data.weeks.map((w) => ({ label: t("growth.weekShort", { n: w.week }), value: w.result.unitsSold, target: w.result.expectedUnits }))}
          format={(n) => num(Math.round(n * 10) / 10)}
          labelHeader={t("growth.weekCol")}
          valueHeader={t("growth.soldCol", { unit: data.unit })}
          targetLabel={t("growth.planCol", { unit: data.unit })}
          height={200}
        />
      )}
      {finished ? (
        <Notice kind="info">{t("growth.finished")}</Notice>
      ) : (
        <form onSubmit={submit} className="mt-4 flex flex-col gap-3" noValidate>
          <h3 className="font-bold">{t("growth.enterWeek", { n: data.nextWeek })}</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field id="ci-units" label={t("growth.unitsSold", { unit: data.unit.charAt(0).toUpperCase() + data.unit.slice(1) })} error={errs.units}>
              <input
                ref={unitsBox}
                id="ci-units"
                inputMode="numeric"
                {...selectOnFocus}
                className={inputClass}
                value={units}
                onChange={(e) => setUnits(e.target.value)}
                aria-invalid={Boolean(errs.units)}
              />
            </Field>
            <Field id="ci-days" label={t("growth.daysWorked")} error={errs.days}>
              <input id="ci-days" inputMode="numeric" className={inputClass} {...selectOnFocus} value={days} onChange={(e) => setDays(e.target.value)} />
            </Field>
            <Field id="ci-problem" label={t("growth.problem")}>
              <select id="ci-problem" className={inputClass} value={problem} onChange={(e) => setProblem(e.target.value)}>
                {data.problems.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <p className="text-sm text-ink/70" data-testid="plan-hint">
            {t("growth.planHint", { perDay: num(data.planPerDay), unit: data.planPerDay === 1 ? (data.unitOne ?? data.unit) : data.unit })}
            {data.planPerDay < data.fullPlanPerDay && ` ${t("growth.planRamp", { month: data.planMonth, full: num(data.fullPlanPerDay) })}`}
          </p>
          {sendFailed && (
            <p className="font-semibold text-risk" role="alert">
              {t("common.sendFailed")}
            </p>
          )}
          <Button type="submit" disabled={busy}>
            {t("growth.save")}
          </Button>
        </form>
      )}
      {data.weeks.length > 1 && (
        <details className="mt-4">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold text-brand">{t("growth.allWeeks")}</summary>
          <ul className="flex flex-col gap-2">
            {[...data.weeks].reverse().map((w) => (
              <li key={w.week} className="rounded-xl border border-ink/10 p-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{t("growth.week", { n: w.week })}</span>
                  <StatusBadge status={w.result.status} />
                  {w.simulated && <SimulatedBadge />}
                </div>
                <p className="mt-1">{w.message}</p>
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="mt-4 flex flex-col gap-2 border-t border-ink/10 pt-3 sm:flex-row sm:items-center">
        <SimulatedBadge label={t("growth.demoBadge")} />
        {!finished && data.nextWeek <= data.simulateUpTo && (
          <Button variant="secondary" disabled={busy} onClick={() => void act("simulate", { toWeek: Math.min(data.simulateUpTo, data.nextWeek + 5) })}>
            {t("growth.simulate")}
          </Button>
        )}
        {data.weeks.length > 0 && (
          <Button variant="secondary" disabled={busy} onClick={() => setAsking(true)}>
            {t("growth.reset")}
          </Button>
        )}
      </div>
      {actFailed && (
        <p className="mt-2 font-semibold text-risk" role="alert">
          {t("common.loadFailed")}
        </p>
      )}
      <ConfirmDialog
        open={asking}
        text={t("growth.resetConfirm")}
        yes={t("growth.reset")}
        no={t("common.cancel")}
        danger
        onYes={() => {
          setAsking(false);
          void act("reset");
        }}
        onNo={() => setAsking(false)}
      />
    </Card>
  );
}

export function GrowthPage() {
  const { t } = useI18n();
  const { fid, me } = useSession();
  const g = useLoad<Growth>(me?.registered ? `/api/project/${fid}/growth` : null, { sameInAllLanguages: true });
  const p = useLoad<ProjectView>(me?.registered ? `/api/project/${fid}` : null);
  if (!me?.registered) return <NeedsRegistration />;
  if (g.error || p.error) return <LoadError onRetry={() => (g.reload(), p.reload())} />;
  if (!g.data || !p.data) return <Loading />;
  // the first months sell less (the plan's ramp-up): the cards show a normal month, and say from when
  const slow = p.data.rampUp?.length ?? 0;
  const normal = g.data.monthly[Math.min(slow, g.data.monthly.length - 1)];
  const last = g.data.monthly[g.data.monthly.length - 1];

  return (
    <div className="flex flex-col gap-4">
      <PageTitle sub={t("growth.sub")}>{t("nav.growth")}</PageTitle>
      <Card title={t("growth.monthlyTitle")} testId="growth-monthly">
        <dl className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
          <div className="rounded-xl bg-paper p-2">
            <dt className="text-sm text-ink/70">{slow ? t("growth.monthlySalesFrom", { n: normal.month }) : t("growth.monthlySales")}</dt>
            <dd className="text-lg font-bold">{inr(normal.sales)}</dd>
          </div>
          <div className="rounded-xl bg-paper p-2">
            <dt className="text-sm text-ink/70">{slow ? t("growth.monthlySurplusFrom", { n: normal.month }) : t("growth.monthlySurplus")}</dt>
            <dd className="text-lg font-bold">{inr(normal.surplus)}</dd>
          </div>
          <div className="rounded-xl bg-paper p-2">
            <dt className="text-sm text-ink/70">{t("growth.after12")}</dt>
            <dd className="text-lg font-bold">{inr(last.cumulativeCash)}</dd>
          </div>
        </dl>
        {slow > 0 && (
          <p className="mb-3 text-ink/80" data-testid="growth-ramp">
            {t("growth.rampNote", { months: g.data.monthly.slice(0, slow).map((m) => t("growth.rampMonth", { n: m.month, sales: inr(m.sales) })).join(", ") })}
          </p>
        )}
        <ColumnChart
          testId="chart-monthly"
          title={t("growth.cashChart")}
          data={g.data.monthly.map((m) => ({ label: t("growth.monthShort", { n: m.month }), value: m.cashAfterLoan }))}
          format={inr}
          labelHeader={t("growth.monthCol")}
          valueHeader={t("growth.cashCol")}
        />
        <p className="mt-2 text-sm text-ink/70">{t("growth.cashNote", { emi: inrP(p.data.facts.emi * 100) })}</p>
      </Card>
      <Card title={t("growth.yearlyTitle")} testId="growth-yearly">
        <div className="flex flex-col gap-6">
          <ColumnChart
            testId="chart-yearly-sales"
            title={t("growth.salesChart")}
            data={g.data.yearly.map((y) => ({ label: t("growth.yearShort", { n: y.year }), value: y.sales }))}
            format={inr}
            labelHeader={t("growth.yearCol")}
            valueHeader={t("growth.salesCol")}
            height={200}
          />
          <ColumnChart
            testId="chart-yearly-profit"
            title={t("growth.profitChart")}
            data={g.data.yearly.map((y) => ({ label: t("growth.yearShort", { n: y.year }), value: y.netProfit }))}
            format={inr}
            labelHeader={t("growth.yearCol")}
            valueHeader={t("growth.profitCol")}
            height={200}
          />
        </div>
      </Card>
      <CheckinSection />
    </div>
  );
}
