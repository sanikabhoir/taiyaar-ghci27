/**
 * Voice answer: tap to start, tap to stop (or hold and release). Stops at 29 s (Sarvam's limit is 30 s).
 * Hidden when voice is turned off (VOICE_ENABLED=false). The recording is kept until it is understood,
 * so "try again" never needs a new recording. If nothing was heard, she is told so (never silent).
 * The microphone works only on https or http://localhost (a browser rule).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, transcribe as apiTranscribe } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useSession } from "../lib/session";

type Status = "idle" | "recording" | "uploading" | "error";

interface Props {
  onTranscript: (text: string) => void;
  transcribe?: (blob: Blob, lang: string) => Promise<string>;
  maxSeconds?: number;
  disabled?: boolean;
  /** Tests render it without a session. */
  force?: boolean;
}

export function HoldToTalk(props: Props) {
  const { config } = useSession();
  if (!config.voiceEnabled && !props.force) return null;
  return <HoldToTalkButton {...props} />;
}

export function HoldToTalkButton({ onTranscript, transcribe = apiTranscribe, maxSeconds = 29, disabled }: Props) {
  const { t, lang } = useI18n();
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState("");
  const [canRetry, setCanRetry] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const lastBlob = useRef<Blob | null>(null);
  const pressedAt = useRef(0);
  /** She left the page, perhaps while the browser was still asking for the microphone. */
  const gone = useRef(false);
  const starting = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const upload = useCallback(
    async (blob: Blob) => {
      setStatus("uploading");
      setError("");
      try {
        const text = (await transcribe(blob, lang)).trim();
        if (!text) throw new ApiError(422, "no_speech", "");
        lastBlob.current = null;
        setCanRetry(false);
        setStatus("idle");
        onTranscript(text);
      } catch (err) {
        const code = err instanceof ApiError ? err.code : "";
        setStatus("error");
        setCanRetry(code !== "no_speech" && code !== "unknown_audio" && lastBlob.current !== null);
        setError(code === "no_speech" || code === "unknown_audio" ? t("voice.noSpeech") : code === "too_long" ? t("voice.tooLong") : t("voice.failed"));
      }
    },
    [lang, onTranscript, t, transcribe],
  );

  const stop = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
  }, []);

  const start = useCallback(async () => {
    if (starting.current || status === "recording" || status === "uploading") return;
    setError("");
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setStatus("error");
      setError(t("voice.insecure"));
      return;
    }
    starting.current = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (gone.current) return stream.getTracks().forEach((tr) => tr.stop());
      const type = ["audio/webm", "audio/ogg", "audio/mp4"].find((m) => MediaRecorder.isTypeSupported?.(m));
      const rec = type ? new MediaRecorder(stream, { mimeType: type }) : new MediaRecorder(stream);
      chunks.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.current.push(e.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        if (gone.current) return; // the page was left: nothing is sent
        const blob = new Blob(chunks.current, { type: (rec.mimeType || type || "audio/webm").split(";")[0] });
        if (blob.size < 1000) {
          setStatus("error");
          setError(t("voice.noSpeech"));
          return;
        }
        lastBlob.current = blob;
        void upload(blob);
      };
      recorder.current = rec;
      rec.start();
      setStatus("recording");
      timer.current = setTimeout(stop, maxSeconds * 1000);
    } catch {
      setStatus("error");
      setError(t("voice.micDenied"));
    } finally {
      starting.current = false;
    }
  }, [maxSeconds, status, stop, t, upload]);

  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      stop();
    };
  }, [stop]);

  const recording = status === "recording";
  return (
    <div className="flex flex-col items-center gap-1">
      <button
        type="button"
        disabled={disabled || status === "uploading"}
        onPointerDown={() => {
          if (disabled) return;
          if (recording) return stop();
          pressedAt.current = Date.now();
          void start();
        }}
        onPointerUp={() => {
          if (recording && Date.now() - pressedAt.current > 400) stop();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            if (recording) stop();
            else void start();
          }
        }}
        aria-pressed={recording}
        aria-label={recording ? t("voice.tapToStop") : t("voice.speak")}
        className={`flex h-16 w-16 touch-none select-none items-center justify-center rounded-full text-3xl text-white shadow ${recording ? "animate-pulse bg-risk" : "bg-brand"} disabled:opacity-50`}
      >
        <span aria-hidden>🎤</span>
      </button>
      <p className="min-h-5 text-sm font-semibold" role="status" aria-live="polite">
        {recording ? t("voice.listening") : status === "uploading" ? t("voice.understanding") : t("voice.speak")}
      </p>
      {status === "error" && (
        <div className="flex flex-col items-center gap-1" role="alert">
          <p className="text-center text-sm text-risk">{error}</p>
          {canRetry && (
            <button type="button" onClick={() => lastBlob.current && void upload(lastBlob.current)} className="min-h-11 rounded-xl border-2 border-brand px-3 font-semibold text-brand">
              {t("common.retry")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
