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

  useEffect(
    () => () => {
      audio.current?.pause();
      if (url.current) URL.revokeObjectURL(url.current);
    },
    [],
  );
  useEffect(() => {
    // new text or language: forget the old audio
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = null;
  }, [text, lang]);

  const play = async () => {
    try {
      setStatus("loading");
      if (!url.current) url.current = URL.createObjectURL(await synthesize(text, lang));
      const a = audio.current ?? new Audio();
      audio.current = a;
      a.src = url.current;
      a.onended = () => setStatus("idle");
      await a.play();
      setStatus("playing");
    } catch {
      setStatus("error");
    }
  };

  const label = status === "playing" ? t("voice.stop") : status === "error" ? t("voice.playFailed") : t("voice.listen");
  return (
    <button
      type="button"
      onClick={() => (status === "playing" ? (audio.current?.pause(), setStatus("idle")) : void play())}
      aria-label={label}
      className={`inline-flex min-h-11 items-center gap-1 rounded-xl border-2 px-3 text-sm font-semibold ${status === "error" ? "border-risk text-risk" : "border-brand text-brand"}`}
    >
      <span aria-hidden>{status === "loading" ? "⏳" : status === "playing" ? "⏸" : "🔊"}</span>
      <span>{label}</span>
    </button>
  );
}
