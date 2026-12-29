import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { langOf } from "../lib/auth.js";
import { ah, HttpError } from "../lib/http.js";
import { getSettings } from "../settings.js";
import { forSpeech, getSpeech } from "../speech/index.js";
import { SpeechError } from "../speech/types.js";

export const router = Router();

/** VOICE_ENABLED=false hides voice in the app and turns these endpoints off. */
router.use("/speech", (_req, _res, next) => {
  next(getSettings().voiceEnabled ? undefined : new HttpError(404, "voice_disabled", "voice is turned off"));
});
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
const Lang = z.enum(["hi", "en"]).default("hi");
const SynthSchema = z.object({ text: z.string().trim().min(1).max(5000), lang: Lang.optional() });

function speechError(err: unknown): never {
  if (err instanceof SpeechError) {
    const status = ["unknown_audio", "too_long", "empty", "no_speech"].includes(err.code) ? 422 : 502;
    throw new HttpError(status, err.code, err.message);
  }
  throw err;
}

router.post(
  "/speech/transcribe",
  upload.single("audio"),
  ah(async (req, res) => {
    const lang = Lang.parse(req.body?.lang ?? langOf(req));
    if (!req.file) throw new HttpError(400, "invalid_input", "audio file is required (field 'audio')");
    try {
      const t = await getSpeech().transcribe(req.file.buffer, req.file.mimetype, lang);
      res.json({ text: t.text, lang: t.lang, provider: getSpeech().name });
    } catch (err) {
      speechError(err);
    }
  }),
);

router.post(
  "/speech/synthesize",
  ah(async (req, res) => {
    const body = SynthSchema.parse(req.body);
    const text = forSpeech(body.text);
    const lang = body.lang ?? langOf(req);
    const speech = getSpeech();
    // Cache by provider + text so replaying a message is free. In her own folder: the text can hold her name and
    // figures, so "delete my data" removes it too.
    const key = crypto.createHash("sha256").update(`${speech.name}|${lang}|${text}`).digest("hex");
    const dir = path.join(getSettings().outputDir, req.auth!.founderId, "tts");
    const file = path.join(dir, `${key}.wav`);
    let audio: Buffer;
    if (fs.existsSync(file)) audio = fs.readFileSync(file);
    else {
      try {
        audio = await speech.synthesize(text, lang);
      } catch (err) {
        speechError(err);
      }
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file, audio);
    }
    res.setHeader("Content-Type", "audio/wav");
    res.setHeader("X-Speech-Provider", speech.name);
    res.send(audio);
  }),
);
