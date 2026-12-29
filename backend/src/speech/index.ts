import { budgetedFetch } from "../lib/budget.js";
import { getSettings } from "../settings.js";
import { MockSpeech } from "./mock.js";
import { SarvamSpeech } from "./sarvam.js";
import type { SpeechProvider } from "./types.js";

let cached: SpeechProvider | null = null;

export function createSpeech(): SpeechProvider {
  const s = getSettings();
  if (s.speechProvider === "sarvam" && s.sarvamApiKey) {
    return new SarvamSpeech(s.sarvamApiKey, { sttModel: s.sarvamSttModel, ttsModel: s.sarvamTtsModel, speaker: s.sarvamTtsSpeaker }, budgetedFetch("speech", s.speechDailyLimit));
  }
  if (s.speechProvider !== "mock") console.warn(`SPEECH_PROVIDER=${s.speechProvider} but no SARVAM_API_KEY: using mock speech.`);
  return new MockSpeech();
}

export function getSpeech(): SpeechProvider {
  if (!cached) cached = createSpeech();
  return cached;
}

export function setSpeech(p: SpeechProvider | null): void {
  cached = p;
}

/**
 * Screens and PDFs write amounts with ₹; the speech service was set up and tested with "Rs", so ₹ is
 * turned back into "Rs " just before synthesis. The voice itself is unchanged.
 */
export const forSpeech = (text: string) => text.replace(/₹\s?/g, "Rs ");
