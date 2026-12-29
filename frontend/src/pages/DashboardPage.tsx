/** Before registration: one main action. After: the verdict and the four section cards. */
import { Link } from "react-router-dom";
import { Card, LoadError, Loading, Notice, PageTitle } from "../components/ui";
import { inr, num } from "../lib/format";
import { useI18n } from "../lib/i18n";
import { useSession } from "../lib/session";
import { useLoad } from "../lib/useLoad";
import type { ProjectView } from "../lib/types";
import { headlineKind, unitFor, verdictHeadline } from "../lib/verdict";

function SectionCard({ to, title, text, testId }: { to: string; title: string; text: string; testId: string }) {
  return (
    <Link to={to} data-testid={testId} className="block rounded-2xl border-2 border-ink/10 bg-white p-4 shadow-sm hover:border-brand focus-visible:border-brand">
      <h2 className="text-xl font-bold text-brand">{title}</h2>
      <p className="mt-1 text-ink/80">{text}</p>
      <span className="mt-3 inline-flex min-h-11 items-center font-bold text-brand" aria-hidden>
        →
      </span>
    </Link>
  );
}

function Registered() {
  const { t, lang, pick } = useI18n();
  const { fid } = useSession();
  const { data, error, reload } = useLoad<ProjectView>(`/api/project/${fid}`);
  if (error) return <LoadError onRetry={reload} />;
  if (!data) return <Loading />;
  const f = data.facts;
  return (
    <>
      <Card testId="verdict-card">
        <Notice kind={headlineKind(data.verdict, f.risks ?? [])}>
          <p className="text-xl font-bold" data-testid="verdict">
            {t(verdictHeadline(data.verdict, f.risks ?? []))}
          </p>
        </Notice>
        <p className="mt-3 text-lg">{data.explanation}</p>
        <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            [t("facts.loan"), inr(f.loan)],
            [t("facts.emi"), inr(f.emi)],
            [t("facts.dailySales"), f.unitsNeededPerDay === null ? "-" : t("facts.unitsADay", { n: num(f.unitsNeededPerDay), unit: unitFor(data, f.unitsNeededPerDay, lang) })],
            [t("facts.scheme"), pick(f.schemeHi, f.scheme)],
          ].map(([k, v]) => (
            <div key={k} className="rounded-xl bg-paper p-2">
              <dt className="text-sm text-ink/70">{k}</dt>
              <dd className="text-lg font-bold">{v}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <SectionCard to="/schemes" testId="card-schemes" title={t("nav.schemes")} text={t("dash.schemesText")} />
        <SectionCard to="/business" testId="card-business" title={t("nav.business")} text={t("dash.businessText")} />
        <SectionCard to="/growth" testId="card-growth" title={t("nav.growth")} text={t("dash.growthText")} />
        <SectionCard to="/practice" testId="card-practice" title={t("nav.practice")} text={t("dash.practiceText")} />
      </div>
      <p className="mt-4">
        <Link to="/register?mode=form" className="inline-flex min-h-11 items-center font-semibold text-brand underline">
          {t("dash.editBusiness")}
        </Link>
      </p>
    </>
  );
}

export function DashboardPage() {
  const { t } = useI18n();
  const { me } = useSession();
  const name = me?.founder.name;
  return (
    <div>
      <PageTitle>{name ? t("dash.helloName", { name }) : t("dash.hello")}</PageTitle>
      {me?.registered ? (
        <Registered />
      ) : (
        <Card testId="register-cta">
          <p className="mb-4 text-lg">{me?.draftStarted ? t("dash.continueText") : t("dash.registerText")}</p>
          <Link to="/register" className="flex min-h-14 items-center justify-center rounded-2xl bg-brand px-6 text-xl font-bold text-white">
            {me?.draftStarted ? t("dash.continueCta") : t("dash.registerCta")}
          </Link>
        </Card>
      )}
    </div>
  );
}
