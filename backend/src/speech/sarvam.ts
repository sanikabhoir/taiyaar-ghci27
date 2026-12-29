/**
 * Sarvam AI speech provider, per docs.sarvam.ai (read via llms.txt):
 *  STT  POST https://api.sarvam.ai/speech-to-text   multipart: file, model (saaras:v4), mode, language_code
 *       -> { request_id, transcript, language_code }   max 30 s of audio per request
 *  TTS  POST https://api.sarvam.ai/text-to-speech   JSON: text (<= 2500 chars), language_code, model, speaker,
 *       output_audio_codec -> { request_id, audios: [base64] }
 *  Auth header: api-subscription-key
 *
 * Checked against the live API (Dec 2026): STT rejects a MIME type with codec parameters, such as the
 * "audio/webm;codecs=opus" that Chrome's MediaRecorder produces ("Invalid file type"), but accepts the
 * same bytes as "audio/webm". So the type is reduced to its base and mapped to one Sarvam accepts.
 */
import { BCP47, type SpeechLang, SpeechError, type SpeechProvider, type Transcript } from "./types.js";
import { chunkText, concatWavs } from "./wav.js";

export const SARVAM_BASE = "https://api.sarvam.ai";
export const TTS_MAX_CHARS = 2500;

/** Base MIME types the Sarvam STT endpoint accepts (from its own error message). */
const STT_TYPES = new Set([
  "audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav", "audio/wave", "audio/aac", "audio/x-aac", "audio/aiff", "audio/x-aiff",
  "audio/ogg", "audio/opus", "audio/flac", "audio/x-flac", "audio/mp4", "audio/x-m4a", "audio/amr", "audio/webm", "video/webm",
]);

/** "audio/webm;codecs=opus" -> "audio/webm"; unknown types -> application/octet-stream (also accepted). */
export function sttMimeType(mimeType: string): string {
  const base = mimeType.split(";")[0].trim().toLowerCase();
  if (base === "video/mp4") return "audio/mp4";
  return STT_TYPES.has(base) ? base : "application/octet-stream";
}

type FetchLike = typeof fetch;

export class SarvamSpeech implements SpeechProvider {
  readonly name = "sarvam";

  constructor(
    private apiKey: string,
    private opts: { sttModel: string; ttsModel: string; speaker: string },
    private fetchImpl: FetchLike = fetch,
  ) {}

  private async check(res: Response): Promise<unknown> {
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = (body as { error?: { message?: string } }).error?.message ?? `HTTP ${res.status}`;
      // a recording Sarvam cannot decode is "could not hear you" for her, not a server failure
      const code = /30 seconds/.test(msg) ? "too_long" : res.status === 400 && /read the file|audio format|invalid file/i.test(msg) ? "unknown_audio" : "provider_error";
      throw new SpeechError(code, `Sarvam: ${msg}`);
    }
    return body;
  }

  async transcribe(audio: Buffer, mimeType: string, lang: SpeechLang): Promise<Transcript> {
    if (!audio.length) throw new SpeechError("empty", "No audio received");
    const form = new FormData();
    const type = sttMimeType(mimeType);
    const ext = type.includes("webm") ? "webm" : type.includes("ogg") ? "ogg" : type.includes("mp4") || type.includes("m4a") ? "m4a" : type.includes("mpeg") || type.includes("mp3") ? "mp3" : "wav";
    form.append("file", new Blob([new Uint8Array(audio)], { type }), `audio.${ext}`);
    form.append("model", this.opts.sttModel);
    form.append("mode", "transcribe");
    form.append("language_code", BCP47[lang]);
    const res = await this.fetchImpl(`${SARVAM_BASE}/speech-to-text`, {
      method: "POST",
      headers: { "api-subscription-key": this.apiKey },
      body: form,
    });
    const body = (await this.check(res)) as { transcript?: string; language_code?: string | null };
    const text = (body.transcript ?? "").trim();
    if (!text) throw new SpeechError("no_speech", "No speech was heard in the recording");
    return { text, lang: body.language_code?.startsWith("en") ? "en" : lang };
  }

  async synthesize(text: string, lang: SpeechLang): Promise<Buffer> {
    if (!text.trim()) throw new SpeechError("empty", "No text to speak");
    const parts: Buffer[] = [];
    for (const chunk of chunkText(text, TTS_MAX_CHARS - 100)) {
      const res = await this.fetchImpl(`${SARVAM_BASE}/text-to-speech`, {
        method: "POST",
        headers: { "api-subscription-key": this.apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          text: chunk,
          language_code: BCP47[lang],
          model: this.opts.ttsModel,
          speaker: this.opts.speaker,
          output_audio_codec: "wav",
          speech_sample_rate: 22050,
        }),
      });
      const body = (await this.check(res)) as { audios?: string[] };
      if (!body.audios?.length) throw new SpeechError("provider_error", "Sarvam returned no audio");
      parts.push(Buffer.from(body.audios[0], "base64"));
    }
    return concatWavs(parts);
  }
}
