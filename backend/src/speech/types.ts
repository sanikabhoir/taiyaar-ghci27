export type SpeechLang = "hi" | "en";

export interface Transcript {
  text: string;
  lang: SpeechLang;
}

export interface SpeechProvider {
  readonly name: string;
  transcribe(audio: Buffer, mimeType: string, lang: SpeechLang): Promise<Transcript>;
  /** Returns a WAV file. */
  synthesize(text: string, lang: SpeechLang): Promise<Buffer>;
}

export class SpeechError extends Error {
  constructor(
    readonly code: "unknown_audio" | "provider_error" | "too_long" | "empty" | "no_speech",
    message: string,
  ) {
    super(message);
  }
}

export const BCP47: Record<SpeechLang, string> = { hi: "hi-IN", en: "en-IN" };
