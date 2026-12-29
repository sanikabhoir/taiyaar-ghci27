/** Schemes you are eligible for: scheme, subsidy and own share, eligibility, documents, to-do list, questions with sources. */
import { useRef, useState } from "react";
import { Button, Card, LoadError, Loading, NeedsRegistration, Notice, PageTitle } from "../components/ui";
import { PlayButton } from "../components/PlayButton";
import { SchemeNotice, type SchemeNoticeData } from "../components/SchemeNotice";
import { api, ApiError } from "../lib/api";
import { inr } from "../lib/format";
import { type StringKey, useI18n } from "../lib/i18n";
import { papers } from "../lib/papers";
import { useSession } from "../lib/session";
import type { EligibilityCheck, ProjectView } from "../lib/types";
import { useLoad } from "../lib/useLoad";

/** The papers she has ticked, kept on this phone only. */
function Papers({ list }: { list: ChecklistData["checklist"] }) {
  const { pick } = useI18n();
  const { fid } = useSession();
  const [ticked, setTicked] = useState(() => papers.get(fid));
  const toggle = (id: string) => {
    const next = ticked.includes(id) ? ticked.filter((x) => x !== id) : [...ticked, id];
    setTicked(next);
    papers.set(fid, next);
  };
  return (
    <ul className="flex flex-col gap-1">
      {list.map((d) => (
        <li key={d.id}>
          <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1">
            <input type="checkbox" className="mt-0.5 h-6 w-6 shrink-0 cursor-pointer accent-brand" checked={ticked.includes(d.id)} onChange={() => toggle(d.id)} />
            <span>{pick(d.hi, d.en)}</span>
          </label>
        </li>
      ))}
    </ul>
  );
}

interface ChecklistData {
  notice?: SchemeNoticeData | null;
  checklist: Array<{ id: string; hi: string; en: string }>;
  todo: Array<{ id: string; whereHi: string; whereEn: string; sayHi: string; sayEn: string; carry: Array<{ id: string; hi: string; en: string }> }>;
}
interface Citation {
  docId: string;
  docTitle: string;
  docTitleHi: string;
  sections: string[];
  pages: number[];
  sourceUrl: string;
  official: boolean;
}
interface Answer {
  found: boolean;
  answer: string;
  crossLanguage: boolean;
  scheme: "pmegp" | "mudra" | "fssai" | null;
  source: "guideline" | "checked" | "settings" | "none";
  citations: Citation[];
  eligibility: EligibilityCheck[] | null;
}

const isDevanagari = (s: string) => /[\u0900-\u097F]/.test(s);
/** Sections are shown only in the page's own script (an English heading never appears in Hindi mode). */
const sectionsIn = (c: Citation, lang: "hi" | "en") => c.sections.filter((x) => (lang === "hi" ? isDevanagari(x) && !/[A-Za-z]{4,}/.test(x) : !isDevanagari(x)));

/** The official document, opened at the first page cited (PDFs only). */
const linkOf = (c: Citation) => (!c.sourceUrl.startsWith("http") ? undefined : c.sourceUrl.endsWith(".pdf") && c.pages.length ? `${c.sourceUrl}#page=${c.pages[0]}` : c.sourceUrl);

function Eligibility({ checks }: { checks: EligibilityCheck[] }) {
  const { t, pick } = useI18n();
  return (
    <ul className="flex flex-col gap-2">
      {checks.map((c) => (
        <li key={c.id} className="flex items-start gap-2">
          <span aria-hidden className={c.passed ? "text-ok" : "text-risk"}>
            {c.passed ? "✔" : "✖"}
          </span>
          <span>
            <span className="sr-only">{c.passed ? t("schemes.passed") : t("schemes.failed")}: </span>
            {pick(c.messageHi, c.messageEn)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Ask() {
  const { t, lang, pick } = useI18n();
  const { fid } = useSession();
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [a, setA] = useState<(Answer & { question: string }) | null>(null);
  const [history, setHistory] = useState<Array<{ q: string; a: string }>>([]);
  const [err, setErr] = useState("");
  const box = useRef<HTMLTextAreaElement | null>(null);
  const ask = async (e: React.FormEvent) => {
    e.preventDefault();
    const question = q.trim();
    if (question.length < 3) return setErr(t("schemes.askTooShort"));
    setBusy(true);
    setErr("");
    try {
      // her profile and the scheme on this page are added by the server; the last answers come from here
      const r = await api.post<Answer>("/api/schemes/ask", { question, founderId: fid, history: history.slice(-3) });
      setA({ ...r, question });
      setHistory((h) => [...h, { q: question, a: r.answer }].slice(-3));
      setQ(""); // sent: clear the box (on failure the text stays)
    } catch (e2) {
      setErr(e2 instanceof ApiError && e2.code === "invalid_input" ? t("schemes.askTooShort") : t("common.loadFailed"));
    } finally {
      setBusy(false);
      box.current?.focus({ preventScroll: true });
    }
  };
  return (
    <Card title={t("schemes.askTitle")} testId="scheme-ask">
      <form onSubmit={ask} className="flex flex-col gap-2">
        <label htmlFor="scheme-q" className="font-semibold">
          {t("schemes.askLabel")}
        </label>
        <textarea
          ref={box}
          id="scheme-q"
          rows={2}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("schemes.askPlaceholder")}
          className="rounded-xl border-2 border-ink/40 p-3 text-lg"
        />
        <Button type="submit" disabled={busy}>
          {busy ? t("common.loading") : t("schemes.askButton")}
        </Button>
      </form>
      {err && <p className="mt-2 font-semibold text-risk" role="alert">{err}</p>}
      {a && (
        <div className="mt-4 flex flex-col gap-3" data-testid="scheme-answer" data-scheme={a.scheme ?? ""} data-source={a.source} lang={lang}>
          <p className="text-ink/80">
            <span className="font-semibold">{t("schemes.youAsked")}: </span>
            {a.question}
          </p>
          {a.scheme && <p className="font-semibold" data-testid="scheme-about">{t("schemes.about", { scheme: t(`scheme.${a.scheme}` as StringKey) })}</p>}
          <Notice kind={a.found && (a.source === "guideline" || a.source === "checked") ? "info" : "warn"}>
            <p className="text-lg">{a.answer}</p>
          </Notice>
          <PlayButton text={a.answer} />
          {a.citations.length > 0 && (
            <div>
              <h3 className="font-bold">{t("schemes.sources")}</h3>
              <ul className="mt-1 flex flex-col gap-1 text-sm" data-testid="scheme-sources">
                {a.citations.map((c) => {
                  const secs = sectionsIn(c, lang);
                  // an answer from Taiyaar's settings: say so plainly, with no document link or section
                  if (c.docId.startsWith("settings:"))
                    return (
                      <li key={c.docId} className="font-semibold" data-testid="settings-source">
                        {pick(c.docTitleHi, c.docTitle)}
                      </li>
                    );
                  return (
                    <li key={c.docId}>
                      <a href={linkOf(c)} target="_blank" rel="noreferrer" className="font-semibold text-brand underline">
                        {pick(c.docTitleHi, c.docTitle)}
                      </a>
                      {secs.length > 0 && <span>{` · ${t("schemes.section")}: ${secs.join("; ")}`}</span>}
                      {c.pages.length > 0 && <span>{` · ${t("schemes.pages", { pages: c.pages.join(", ") })}`}</span>}
                      {!c.official && <span>{` · ${t("schemes.notOfficial")}`}</span>}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          <p className="text-sm text-ink/70" data-testid="scheme-footer">
            {t(a.source === "checked" ? "schemes.disclaimerChecked" : a.source === "settings" ? "schemes.disclaimerSettings" : a.source === "guideline" ? "schemes.disclaimer" : "schemes.disclaimerNone")}
          </p>
        </div>
      )}
    </Card>
  );
}

export function SchemesPage() {
  const { t, pick } = useI18n();
  const { fid, me } = useSession();
  const project = useLoad<ProjectView>(me?.registered ? `/api/project/${fid}` : null);
  const lists = useLoad<ChecklistData>(me?.registered ? `/api/schemes/checklist/${fid}` : null, { sameInAllLanguages: true });
  if (!me?.registered) return <NeedsRegistration />;
  if (project.error || lists.error) return <LoadError onRetry={() => (project.reload(), lists.reload())} />;
  if (!project.data || !lists.data) return <Loading />;
  const f = project.data.facts;
  const checks = project.data.plan === "suggested" && project.data.result.suggested ? project.data.result.suggested.eligibility : project.data.result.full.eligibility;

  return (
    <div className="flex flex-col gap-4">
      <PageTitle sub={t("schemes.sub")}>{t("nav.schemes")}</PageTitle>
      <Card title={t("schemes.yourScheme")} testId="scheme-summary">
        <p className="text-2xl font-bold" data-testid="scheme-name">
          {pick(f.schemeHi, f.scheme)}
          {f.mudraCategory && <span className="ml-2 text-lg font-semibold">({t(`mudra.${f.mudraCategory}` as StringKey)})</span>}
        </p>
        <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-4">
          {[
            [t("facts.projectCost"), inr(f.projectCost)],
            f.subsidy > 0 ? [t("facts.subsidy", { years: f.subsidyLockInYears }), inr(f.subsidy)] : [t("facts.subsidyNone"), t("facts.subsidyNoneValue")],
            [t("facts.ownContribution"), inr(f.ownContribution)],
            [t("facts.loan"), inr(f.loan)],
          ].map(([k, v]) => (
            <div key={k} className="rounded-xl bg-paper p-2">
              <dt className="text-sm text-ink/70">{k}</dt>
              <dd className="text-lg font-bold">{v}</dd>
            </div>
          ))}
        </dl>
        {f.subsidy > 0 && <p className="mt-2 text-sm text-ink/70">{t("schemes.subsidyNote")}</p>}
      </Card>
      {lists.data.notice && <SchemeNotice notice={lists.data.notice} />}
      <Card title={t("schemes.eligibility")}>
        <Eligibility checks={checks} />
      </Card>
      <Card title={t("schemes.documents")} testId="documents">
        <Papers list={lists.data.checklist} />
        <p className="mt-2 text-sm text-ink/70">{t("schemes.noIdNumbers")}</p>
      </Card>
      <Card title={t("schemes.todo")} testId="todo">
        <ol className="flex flex-col gap-4">
          {lists.data.todo.map((s, i) => (
            <li key={s.id} className="rounded-xl bg-paper p-3">
              <p className="font-bold">{`${i + 1}. ${pick(s.whereHi, s.whereEn)}`}</p>
              {s.carry.length > 0 && <p className="mt-1">{`${t("schemes.carry")}: ${s.carry.map((c) => pick(c.hi, c.en)).join(", ")}`}</p>}
              <p className="mt-1 italic">{`${t("schemes.say")}: “${pick(s.sayHi, s.sayEn)}”`}</p>
            </li>
          ))}
        </ol>
      </Card>
      <Ask />
    </div>
  );
}
