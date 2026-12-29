/** Interview practice: the bank loan officer's questions, with feedback on each answer. */
import { useState } from "react";
import { HoldToTalk } from "../components/HoldToTalk";
import { PlayButton } from "../components/PlayButton";
import { TextAnswer } from "../components/TextFallback";
import { Button, Card, LoadError, Loading, NeedsRegistration, Notice, PageTitle } from "../components/ui";
import { api } from "../lib/api";
import { type StringKey, useI18n } from "../lib/i18n";
import { useSession } from "../lib/session";
import { useLoad } from "../lib/useLoad";

type Rating = "clear" | "needs_detail" | "risky";
interface View {
  state: { index: number; done: boolean; question: string | null; turns: Array<{ qid: string; question: string; answer: string; rating: Rating; feedback: string }> } | null;
  summary: { answered: number; total: number; clear: number; needsDetail: number; risky: number; tips: string[] } | null;
  total: number;
}

const RATING_STYLE: Record<Rating, string> = { clear: "border-ok bg-green-50", needs_detail: "border-warn bg-amber-50", risky: "border-risk bg-red-50" };
const RATING_ICON: Record<Rating, string> = { clear: "✔", needs_detail: "!", risky: "✖" };

export function PracticePage() {
  const { t } = useI18n();
  const { fid, me } = useSession();
  const { data, error, reload, setData } = useLoad<View>(me?.registered ? `/api/rehearsal/${fid}` : null);
  const [busy, setBusy] = useState(false);
  const [sendFailed, setSendFailed] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!me?.registered) return <NeedsRegistration />;
  if (error) return <LoadError onRetry={reload} />;
  if (!data) return <Loading />;

  /** Returns false if it failed: the answer box then keeps her text. */
  const call = async (path: string, body?: unknown): Promise<boolean> => {
    setBusy(true);
    setSendFailed(false);
    try {
      setData(await api.post<View>(`/api/rehearsal/${fid}/${path}`, body));
      return true;
    } catch {
      setSendFailed(true);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const restart = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await api.post(`/api/rehearsal/${fid}/restart`);
      setData(await api.post<View>(`/api/rehearsal/${fid}/start`));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const s = data.state;

  return (
    <div className="flex flex-col gap-4">
      <PageTitle sub={t("practice.sub")}>{t("nav.practice")}</PageTitle>
      {!s ? (
        <Card>
          <p className="mb-3 text-lg">{t("practice.intro", { n: data.total })}</p>
          <Button onClick={() => void call("start")} disabled={busy}>
            {t("practice.start")}
          </Button>
          {sendFailed && (
            <p className="mt-2 font-semibold text-risk" role="alert">
              {t("common.loadFailed")}
            </p>
          )}
        </Card>
      ) : (
        <>
          {s.turns.length > 0 && (
            <Card title={t("practice.feedbackTitle")} testId="practice-turns">
              <ol className="flex flex-col gap-3">
                {s.turns.map((turn, i) => (
                  <li key={i} className={`rounded-xl border-l-4 p-3 ${RATING_STYLE[turn.rating]}`}>
                    <p className="font-semibold">{`${i + 1}. ${turn.question}`}</p>
                    <p className="mt-1 text-ink/80">{`${t("practice.yourAnswer")}: ${turn.answer}`}</p>
                    <p className="mt-1 font-bold" data-testid="practice-rating">
                      <span aria-hidden>{RATING_ICON[turn.rating]} </span>
                      {t(`rating.${turn.rating}` as StringKey)}
                    </p>
                    <p className="mt-1">{turn.feedback}</p>
                  </li>
                ))}
              </ol>
            </Card>
          )}
          {s.done ? (
            data.summary && (
              <Card title={t("practice.summaryTitle")} testId="practice-summary">
                <Notice kind={data.summary.risky ? "warn" : "ok"}>
                  <p className="text-lg font-semibold">{t("practice.summary", { clear: data.summary.clear, detail: data.summary.needsDetail, risky: data.summary.risky, total: data.summary.total })}</p>
                </Notice>
                {data.summary.tips.length > 0 && (
                  <ul className="mt-3 list-disc pl-5">
                    {data.summary.tips.map((tip, i) => (
                      <li key={i}>{tip}</li>
                    ))}
                  </ul>
                )}
                <Button className="mt-4" onClick={() => void restart()} disabled={busy}>
                  {t("practice.again")}
                </Button>
                {failed && (
                  <p className="mt-2 font-semibold text-risk" role="alert">
                    {t("common.loadFailed")}
                  </p>
                )}
              </Card>
            )
          ) : (
            <Card title={t("practice.question", { n: s.index + 1, total: data.total })} testId="practice-question">
              <p className="text-xl font-semibold" data-testid="officer-question">
                {s.question}
              </p>
              {s.question && (
                <div className="mt-2">
                  <PlayButton text={s.question} />
                </div>
              )}
              <div className="mt-4 flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <TextAnswer id="practice-answer" onSubmit={(text) => call("answer", { text })} disabled={busy} />
                </div>
                <HoldToTalk onTranscript={(text) => void call("answer", { text })} disabled={busy} />
              </div>
              {sendFailed && (
                <p className="mt-2 font-semibold text-risk" role="alert">
                  {t("common.sendFailed")}
                </p>
              )}
              <p className="mt-2 text-sm text-ink/70">{t("practice.tip")}</p>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
