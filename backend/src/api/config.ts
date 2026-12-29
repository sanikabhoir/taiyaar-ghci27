/** Public feature flags for the app (no secrets). */
import { Router } from "express";
import { getLLM } from "../llm/index.js";
import { ah } from "../lib/http.js";
import { getSettings } from "../settings.js";
import { getSpeech } from "../speech/index.js";

export const router = Router();

router.get(
  "/config",
  ah(async (_req, res) => {
    const s = getSettings();
    const llm = await getLLM();
    res.json({
      voiceEnabled: s.voiceEnabled,
      /** false = the quotation check works by typing the amounts (the AI provider cannot read photos). */
      quotationPhotoEnabled: llm.supportsVision,
      llmProvider: llm.name,
      speechProvider: getSpeech().name,
    });
  }),
);
