/** Reads a message aloud (Sarvam text-to-speech). Hidden when voice is turned off. */
import { useEffect, useRef, useState } from "react";
import { synthesize as apiSynthesize } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useSession } from "../lib/session";

type Status = "idle" | "loading" | "playing" | "error";

interface Props {
  text: string;
  synthesize?: (text: string, lang: string) => Promise<Blob>;
  force?: boolean;
}

/** Stops whatever is being read aloud: only one voice at a time. */
let stopOther: (() => void) | null = null;

export function PlayButton(props: Props) {
  const { config } = useSession();
  if (!config.voiceEnabled && !props.force) return null;
  return <PlayButtonInner {...props} />;
}

function PlayButtonInner({ text, synthesize = apiSynthesize }: Props) {
  const { t, lang } = useI18n();
  const [status, setStatus] = useState<Status>("idle");
  const audio = useRef<HTMLAudioElement | null>(null);
  const url = useRef<string | null>(null);

  /** Counts up when the text changes, the page is left or another button plays: a voice still loading is then dropped. */
  const turn = useRef(0);

  useEffect(
    () => () => {
      // new text or language, or the page is left: stop, and forget the old audio
      turn.current += 1;
      audio.current?.pause();
      if (url.current) URL.revokeObjectURL(url.current);
      url.current = null;
      setStatus("idle");
    },
    [text, lang],
  );

  const play = async () => {
    stopOther?.();
    const mine = ++turn.current;
    stopOther = () => {
      if (turn.current !== mine) return;
      turn.current += 1;
      audio.current?.pause();
      setStatus("idle");
    };
    try {
      setStatus("loading");
      if (!url.current) {
        const blob = await synthesize(text, lang);
        if (turn.current !== mine) return;
        url.current = URL.createObjectURL(blob);
      }
      const a = audio.current ?? new Audio();
      audio.current = a;
      a.src = url.current;
      a.onended = () => setStatus("idle");
      await a.play();
      if (turn.current === mine) setStatus("playing");
    } catch {
      if (turn.current === mine) setStatus("error");
    }
  };

  const label = status === "playing" ? t("voice.stop") : status === "error" ? t("voice.playFailed") : t("voice.listen");
  return (
    <button
      type="button"
      disabled={status === "loading"}
      onClick={() => (status === "playing" ? (audio.current?.pause(), setStatus("idle")) : void play())}
      aria-label={label}
      className={`inline-flex min-h-11 items-center gap-1 rounded-xl border-2 px-3 text-sm font-semibold ${status === "error" ? "border-risk text-risk" : "border-brand text-brand"}`}
    >
      <span aria-hidden>{status === "loading" ? "⏳" : status === "playing" ? "⏸" : "🔊"}</span>
      <span>{label}</span>
    </button>
  );
}
