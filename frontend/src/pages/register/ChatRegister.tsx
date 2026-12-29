/** Register by chat: Taiyaar asks one question at a time; numbers are read back for a yes/no. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { HoldToTalk } from "../../components/HoldToTalk";
import { PlayButton } from "../../components/PlayButton";
import { TextAnswer } from "../../components/TextFallback";
import { Button, Card, LoadError, Loading, Notice } from "../../components/ui";
import { api } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { useSession } from "../../lib/session";
import type { ChatReply } from "../../lib/types";

interface Turn {
  role: "taiyaar" | "founder";
  text: string;
}
interface StartReply {
  reply: ChatReply;
  progress: { answered: number; total: number };
  done: boolean;
  verdict?: string | null;
}

const formLink = (field?: string) => `/register?mode=form${field ? `&focus=${encodeURIComponent(field)}` : ""}`;

export function ChatRegister() {
  const { t, lang } = useI18n();
  const { fid, refresh } = useSession();
  const qc = useQueryClient();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [reply, setReply] = useState<ChatReply | null>(null);
  const [progress, setProgress] = useState({ answered: 0, total: 9 });
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [sendFailed, setSendFailed] = useState(false);
  const [asking, setAsking] = useState(false); // the "start over?" dialog
  const log = useRef<HTMLDivElement | null>(null);
  const last = useRef<HTMLLIElement | null>(null);
  // bumped on every send: a (re)load that finishes after she has sent something must not overwrite the log
  const epoch = useRef(0);

  const load = useCallback(async () => {
    setFailed(false);
    const at = epoch.current;
    try {
      // through the cache, so StrictMode's double mount starts the chat (and adds its question) only once
      const { r, tr } = await qc.fetchQuery({
        queryKey: ["chat-start", fid, lang],
        gcTime: 0,
        queryFn: async () => {
          const r = await api.post<StartReply>(`/api/interview/${fid}/start`);
          // the stored transcript (in her language) already ends with the question just asked
          return { r, tr: (await api.get<{ transcript: Turn[] }>(`/api/interview/${fid}`)).transcript };
        },
      });
      if (epoch.current !== at) return;
      setTurns(tr.length ? tr : [{ role: "taiyaar", text: r.reply.text }]);
      setReply(r.reply);
      setProgress(r.progress);
      setDone(r.done);
    } catch {
      setFailed(true);
    }
  }, [fid, lang, qc]);

  useEffect(() => {
    void load();
  }, [load]);

  // Only when a message is ADDED (or the typing indicator appears): scroll the chat list - never the page -
  // so the newest message is fully in view. Typing in the box does not change these, so it never scrolls.
  const toNewest = useCallback(() => {
    const box = log.current;
    if (!box) return;
    const el = box.querySelector<HTMLElement>("[data-typing]") ?? last.current;
    if (!el) return;
    const b = box.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    // a message taller than the list: show its start; otherwise show all of it, bottom edge included
    const delta = r.height > b.height ? r.top - b.top : r.bottom - b.bottom + 4;
    if (delta > 0 || r.top < b.top) box.scrollTop += delta;
  }, []);
  useLayoutEffect(toNewest, [turns.length, busy, toNewest]);
  // the window got narrower or the phone keyboard opened: keep the newest message in view
  const ready = reply !== null; // the list exists only once the first question is in
  useEffect(() => {
    const box = log.current;
    if (!box || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => toNewest());
    ro.observe(box);
    return () => ro.disconnect();
  }, [toNewest, ready]);

  /** Send one answer (or the skip action). Returns false if it failed, so the typed text is kept. */
  const send = async (body: { text: string } | { action: "skip" }, shown: string): Promise<boolean> => {
    epoch.current += 1;
    setBusy(true);
    setSendFailed(false);
    setTurns((tr) => [...tr, { role: "founder", text: shown }]);
    try {
      const r = await api.post<StartReply>(`/api/interview/${fid}/answer`, body);
      setTurns((tr) => [...tr, { role: "taiyaar", text: r.reply.text }]);
      setReply(r.reply);
      setProgress(r.progress);
      if (r.done) {
        setDone(true);
        await refresh();
      }
      return true;
    } catch {
      setTurns((tr) => tr.slice(0, -1)); // not sent: take her message back out of the log
      setSendFailed(true);
      return false;
    } finally {
      setBusy(false);
      // after a Yes/No/skip button too: the cursor goes back to the answer box (without scrolling)
      requestAnimationFrame(() => {
        const a = document.activeElement;
        if (!(a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement)) document.getElementById("answer-text")?.focus({ preventScroll: true });
      });
    }
  };
  const answer = (text: string) => send({ text }, text);

  // Start over clears her answers AND her business details and results (one shared profile), after she confirms.
  const restart = async () => {
    setAsking(false);
    epoch.current += 1;
    try {
      await api.post(`/api/interview/${fid}/restart`);
      setDone(false);
      await refresh(); // the dashboard and every page now see "not registered"
      await load();
    } catch {
      setSendFailed(true);
    }
  };

  if (failed && !reply) return <LoadError onRetry={load} />;
  if (!reply) return <Loading />;

  return (
    <Card>
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="font-semibold" data-testid="chat-progress">
          {t("chat.progress", { answered: progress.answered, total: progress.total })}
        </p>
        <Button variant="secondary" onClick={() => setAsking(true)}>
          {t("chat.restart")}
        </Button>
      </div>
      <div className="h-2 w-full overflow-hidden rounded bg-ink/10" aria-hidden>
        <div className="h-full bg-brand" style={{ width: `${Math.min(100, (progress.answered / progress.total) * 100)}%` }} />
      </div>
      <div ref={log} className="mt-4 h-[55dvh] min-h-64 overflow-y-auto overscroll-contain sm:h-auto sm:max-h-[50vh]" data-testid="chat-scroll">
      <ol
        className="flex flex-col gap-3"
        aria-live="polite"
        data-testid="chat-log"
        data-field={reply.field ?? ""}
        data-expects={reply.expects}
        data-kind={reply.kind}
      >
        {turns.map((m, i) => (
          <li
            key={i}
            ref={i === turns.length - 1 ? last : undefined}
            className={`max-w-[85%] rounded-2xl px-4 py-2 text-lg ${m.role === "taiyaar" ? "self-start bg-paper" : "self-end bg-brand text-white"}`}
          >
            <span className="sr-only">{m.role === "taiyaar" ? t("app.name") : t("chat.you")}: </span>
            <span data-testid="turn-text">{m.text}</span>
            {m.role === "taiyaar" && i === turns.length - 1 && (
              <div className="mt-1">
                <PlayButton text={m.text} />
              </div>
            )}
          </li>
        ))}
      </ol>
      {busy && (
        <div data-typing data-testid="typing" role="status" className="mt-3 inline-flex items-center gap-2 rounded-2xl bg-paper px-4 py-2 text-base text-ink/80">
          <span aria-hidden className="flex gap-1">
            <span className="h-2 w-2 animate-bounce rounded-full bg-ink/50" />
            <span className="h-2 w-2 animate-bounce rounded-full bg-ink/50 [animation-delay:150ms]" />
            <span className="h-2 w-2 animate-bounce rounded-full bg-ink/50 [animation-delay:300ms]" />
          </span>
          {t("chat.typing")}
        </div>
      )}
      </div>
      {/* The answer area stays at the bottom of the chat card, always in view. */}
      <div className="sticky bottom-0 z-10 -mx-4 mt-3 sm:-mx-5 sm:px-5 flex flex-col gap-3 border-t-2 border-ink/10 bg-white px-4 pt-3 pb-3" data-testid="chat-input-area">
        {sendFailed && (
          <p className="font-semibold text-risk" role="alert">
            {t("common.sendFailed")}
          </p>
        )}
        {done ? (
          <Notice kind="ok">
            <p className="mb-2 text-lg font-semibold">{t("chat.done")}</p>
            <Link to="/" className="inline-flex min-h-12 items-center rounded-xl bg-brand px-5 text-lg font-bold text-white">
              {t("chat.toDashboard")}
            </Link>
          </Notice>
        ) : reply.kind === "form" ? (
          <Notice kind="warn">
            <Link to={formLink(reply.formField)} className="inline-flex min-h-12 items-center rounded-xl bg-brand px-5 text-lg font-bold text-white" data-testid="chat-to-form">
              {t("chat.finishInForm")}
            </Link>
          </Notice>
        ) : (
          <>
            {reply.expects === "yesno" && (
              <div className="grid grid-cols-2 gap-2">
                {([["common.yes", "primary"], ["common.no", "secondary"]] as const).map(([key, variant]) => (
                  <Button key={key} variant={variant} disabled={busy} onClick={() => void answer(t(key))}>
                    {t(key)}
                  </Button>
                ))}
              </div>
            )}
            {reply.expects === "choice" && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" data-testid="chat-choice">
                <Button disabled={busy} onClick={() => void send({ action: "skip" }, t("chat.skip"))}>
                  {t("chat.skip")}
                </Button>
                <Link
                  to={formLink(reply.formField)}
                  className="inline-flex min-h-12 items-center justify-center rounded-xl border-2 border-brand bg-white px-4 text-lg font-bold text-brand"
                >
                  {t("chat.useForm")}
                </Link>
              </div>
            )}
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <TextAnswer onSubmit={answer} disabled={busy} />
              </div>
              <HoldToTalk onTranscript={(x) => void answer(x)} disabled={busy} />
            </div>
          </>
        )}
      </div>
      <ConfirmDialog
        open={asking}
        text={t("chat.restartConfirm")}
        yes={t("chat.restartYes")}
        no={t("common.cancel")}
        danger
        onYes={() => void restart()}
        onNo={() => setAsking(false)}
      />
    </Card>
  );
}
