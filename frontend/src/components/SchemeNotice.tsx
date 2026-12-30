/** Where to apply for PMEGP, with the official link, and a Mudra loan as another option to compare. */
import { inr } from "../lib/format";
import { type StringKey, useI18n } from "../lib/i18n";
import { Notice } from "./ui";

export interface SchemeNoticeData {
  url: string;
  hi: string;
  en: string;
  mudra: { category: string | null; projectCost: number; ownContribution: number; loan: number; emi: number; verdict: string } | null;
}

export function SchemeNotice({ notice }: { notice: SchemeNoticeData }) {
  const { t, pick } = useI18n();
  const m = notice.mudra;
  return (
    <div data-testid="scheme-notice">
      <Notice kind="info">
        <h2 className="text-lg font-bold">{t("notice.title")}</h2>
        <p className="mt-1">{pick(notice.hi, notice.en)}</p>
        <p className="mt-1 text-sm">
          <a href={notice.url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center font-semibold text-brand underline">
            {t("notice.link")}
          </a>
        </p>
        {m && (
          <div className="mt-2 rounded-xl bg-white p-3" data-testid="plan-b">
            <h3 className="font-bold">{t("notice.mudraTitle")}</h3>
            <p className="mt-1">
              {t("notice.mudra", { category: m.category ? t(`mudra.${m.category}` as StringKey) : "", loan: inr(m.loan), own: inr(m.ownContribution), emi: inr(m.emi) })}
            </p>
          </div>
        )}
      </Notice>
    </div>
  );
}
