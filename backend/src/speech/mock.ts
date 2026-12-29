/**
 * Mock speech provider (offline, deterministic).
 * - transcribe: maps the SHA-256 of fixture audio files (data/fixtures/audio/*.wav) to the
 *   transcripts in data/fixtures/audio/transcripts.json. Unknown audio -> SpeechError("unknown_audio"),
 *   and the UI asks her to type instead.
 * - synthesize: a short, quiet chime followed by silence whose length grows with the text, so
 *   playback states can be exercised. It is clearly not speech (the UI says "mock audio").
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getSettings } from "../settings.js";
import { type SpeechLang, SpeechError, type SpeechProvider, type Transcript } from "./types.js";
import { makeWav } from "./wav.js";

export const MOCK_SAMPLE_RATE = 16000;

export function sha256(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

export function mockDurationSeconds(text: string): number {
  return Math.min(4, Math.max(0.5, text.length * 0.02));
}

export function mockSpeechWav(text: string): Buffer {
  const n = Math.round(mockDurationSeconds(text) * MOCK_SAMPLE_RATE);
  const s = new Int16Array(n);
  const chime = Math.min(n, Math.round(0.25 * MOCK_SAMPLE_RATE));
  for (let i = 0; i < chime; i++) {
    const env = Math.sin((Math.PI * i) / chime);
    s[i] = Math.round(2500 * env * Math.sin((2 * Math.PI * 660 * i) / MOCK_SAMPLE_RATE));
  }
  return makeWav(s, MOCK_SAMPLE_RATE);
}

export class MockSpeech implements SpeechProvider {
  readonly name = "mock";
  private map: Record<string, Transcript> | null = null;

  constructor(private fixtureDir = path.join(getSettings().dataDir, "fixtures", "audio")) {}

  private transcripts(): Record<string, Transcript> {
    if (!this.map) {
      const file = path.join(this.fixtureDir, "transcripts.json");
      const entries = fs.existsSync(file)
        ? (JSON.parse(fs.readFileSync(file, "utf8")) as Array<{ file: string; text: string; lang: SpeechLang }>)
        : [];
      this.map = {};
      for (const e of entries) {
        const p = path.join(this.fixtureDir, e.file);
        if (fs.existsSync(p)) this.map[sha256(fs.readFileSync(p))] = { text: e.text, lang: e.lang };
      }
    }
    return this.map;
  }

  async transcribe(audio: Buffer, _mime: string, lang: SpeechLang): Promise<Transcript> {
    if (!audio.length) throw new SpeechError("empty", "No audio received");
    const hit = this.transcripts()[sha256(audio)];
    if (!hit) {
      throw new SpeechError("unknown_audio", "Mock mode only knows the fixture recordings. Please type your answer.");
    }
    return { text: hit.text, lang: hit.lang ?? lang };
  }

  async synthesize(text: string, _lang: SpeechLang): Promise<Buffer> {
    if (!text.trim()) throw new SpeechError("empty", "No text to speak");
    return mockSpeechWav(text);
  }
}
