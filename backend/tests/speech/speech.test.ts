import fs from "node:fs";
import path from "node:path";
import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { getSettings, resetSettings } from "../../src/settings.js";
import { MockSpeech, mockDurationSeconds } from "../../src/speech/mock.js";
import { SarvamSpeech, sttMimeType } from "../../src/speech/sarvam.js";
import { signUp } from "../helpers/auth.js";
import { startTestDb, stopTestDb } from "../helpers/db.js";
import { SpeechError, type SpeechProvider } from "../../src/speech/types.js";
import { chunkText, concatWavs, makeWav, parseWav, wavDurationSeconds } from "../../src/speech/wav.js";

const fixtureDir = path.join(getSettings().dataDir, "fixtures", "audio");
const fixture = (f: string) => fs.readFileSync(path.join(fixtureDir, f));

/** Contract every SpeechProvider must satisfy (run against the mock here). */
function contract(name: string, make: () => SpeechProvider, knownAudio: () => Buffer, knownText: string) {
  describe(`SpeechProvider contract: ${name}`, () => {
    it("transcribe returns text and a language", async () => {
      const t = await make().transcribe(knownAudio(), "audio/wav", "hi");
      expect(t.text).toBe(knownText);
      expect(["hi", "en"]).toContain(t.lang);
    });
    it("transcribe rejects empty audio with SpeechError", async () => {
      await expect(make().transcribe(Buffer.alloc(0), "audio/wav", "hi")).rejects.toBeInstanceOf(SpeechError);
    });
    it("synthesize returns a playable WAV", async () => {
      const wav = await make().synthesize("Namaste, main Taiyaar hoon", "hi");
      const info = parseWav(wav);
      expect(info.channels).toBe(1);
      expect(info.bitsPerSample).toBe(16);
      expect(wavDurationSeconds(wav)).toBeGreaterThan(0);
    });
    it("synthesize rejects empty text", async () => {
      await expect(make().synthesize("  ", "hi")).rejects.toBeInstanceOf(SpeechError);
    });
  });
}

contract("mock", () => new MockSpeech(fixtureDir), () => fixture("meena_name.wav"), "Mera naam Meena hai");

describe("mock specifics", () => {
  it("unknown audio asks the founder to type", async () => {
    const err = await new MockSpeech(fixtureDir).transcribe(Buffer.from("random"), "audio/webm", "hi").catch((e) => e);
    expect(err).toBeInstanceOf(SpeechError);
    expect(err.code).toBe("unknown_audio");
  });
  it("synthesis is deterministic and grows with text length (capped)", async () => {
    const m = new MockSpeech(fixtureDir);
    const a = await m.synthesize("abc", "hi");
    expect((await m.synthesize("abc", "hi")).equals(a)).toBe(true);
    expect(wavDurationSeconds(await m.synthesize("x".repeat(150), "hi"))).toBeCloseTo(mockDurationSeconds("x".repeat(150)), 2);
    expect(mockDurationSeconds("x".repeat(10000))).toBe(4);
  });
  it("missing fixture directory still works (no transcripts)", async () => {
    const m = new MockSpeech("/nonexistent");
    await expect(m.transcribe(Buffer.from("x"), "audio/wav", "hi")).rejects.toMatchObject({ code: "unknown_audio" });
  });
});

describe("Sarvam provider (offline contract with a fake fetch)", () => {
  const opts = { sttModel: "saaras:v4", ttsModel: "bulbul:v3", speaker: "priya" };

  it("STT: multipart POST to /speech-to-text with the subscription header and model", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fake = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ request_id: "r1", transcript: " teen hazaar ", language_code: "hi-IN" }), { status: 200 });
    }) as unknown as typeof fetch;
    const t = await new SarvamSpeech("KEY", opts, fake).transcribe(Buffer.from("abc"), "audio/webm;codecs=opus", "hi");
    expect(t).toEqual({ text: "teen hazaar", lang: "hi" });
    expect(calls[0].url).toBe("https://api.sarvam.ai/speech-to-text");
    expect((calls[0].init.headers as Record<string, string>)["api-subscription-key"]).toBe("KEY");
    const form = calls[0].init.body as FormData;
    expect(form.get("model")).toBe("saaras:v4");
    expect(form.get("language_code")).toBe("hi-IN");
    expect((form.get("file") as File).name).toBe("audio.webm");
    // Sarvam rejects "audio/webm;codecs=opus" (checked against the live API): only the base type is sent
    expect((form.get("file") as File).type).toBe("audio/webm");
  });

  it("MIME types are reduced to ones Sarvam accepts", () => {
    expect(sttMimeType("audio/webm;codecs=opus")).toBe("audio/webm");
    expect(sttMimeType("audio/ogg; codecs=opus")).toBe("audio/ogg");
    expect(sttMimeType("audio/mp4")).toBe("audio/mp4");
    expect(sttMimeType("video/mp4")).toBe("audio/mp4");
    expect(sttMimeType("audio/x-caf")).toBe("application/octet-stream");
  });

  it("a file Sarvam cannot decode means 'could not hear you' (the app offers typing), not a server error", async () => {
    const fake = (async () => new Response(JSON.stringify({ error: { message: "Failed to read the file, please check the audio format." } }), { status: 400 })) as unknown as typeof fetch;
    await expect(new SarvamSpeech("K", opts, fake).transcribe(Buffer.from("a"), "audio/webm", "hi")).rejects.toMatchObject({ code: "unknown_audio" });
  });

  it("an empty transcript is an error (no speech heard), not a silent nothing", async () => {
    const fake = (async () => new Response(JSON.stringify({ transcript: "  ", language_code: null }), { status: 200 })) as unknown as typeof fetch;
    await expect(new SarvamSpeech("K", opts, fake).transcribe(Buffer.from("a"), "audio/wav", "hi")).rejects.toMatchObject({ code: "no_speech" });
  });

  it("TTS: JSON POST, decodes base64 audios[0], joins chunks for long text", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const wav = makeWav(new Int16Array(100), 22050);
    const fake = (async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ request_id: "r", audios: [wav.toString("base64")] }), { status: 200 });
    }) as unknown as typeof fetch;
    const long = "Yeh ek lamba vakya hai. ".repeat(200); // ~4,800 chars -> 2+ chunks
    const out = await new SarvamSpeech("KEY", opts, fake).synthesize(long, "hi");
    expect(bodies.length).toBeGreaterThanOrEqual(2);
    for (const b of bodies) {
      expect(String(b.text).length).toBeLessThanOrEqual(2500);
      expect(b).toMatchObject({ language_code: "hi-IN", model: "bulbul:v3", speaker: "priya", output_audio_codec: "wav" });
    }
    expect(parseWav(out).data.length).toBe(200 * bodies.length);
  });

  it("maps API errors to SpeechError (30 s limit -> too_long)", async () => {
    const fake = (async () =>
      new Response(JSON.stringify({ error: { message: "Audio duration exceeds the maximum limit of 30 seconds" } }), {
        status: 400,
      })) as unknown as typeof fetch;
    await expect(new SarvamSpeech("K", opts, fake).transcribe(Buffer.from("a"), "audio/wav", "hi")).rejects.toMatchObject({ code: "too_long" });
    const bad = (async () => new Response("oops", { status: 500 })) as unknown as typeof fetch;
    await expect(new SarvamSpeech("K", opts, bad).synthesize("hi", "en")).rejects.toMatchObject({ code: "provider_error" });
    const empty = (async () => new Response(JSON.stringify({ audios: [] }), { status: 200 })) as unknown as typeof fetch;
    await expect(new SarvamSpeech("K", opts, empty).synthesize("hi", "hi")).rejects.toMatchObject({ code: "provider_error" });
  });
});

describe("WAV helpers", () => {
  it("chunkText keeps chunks under the limit and prefers sentences", () => {
    const chunks = chunkText("Ek. Do. Teen.", 6);
    expect(chunks).toEqual(["Ek.", "Do.", "Teen."]);
    expect(chunkText("x".repeat(25), 10)).toEqual(["x".repeat(10), "x".repeat(10), "x".repeat(5)]);
  });
  it("concat rejects mixed formats and parse rejects non-WAV", () => {
    expect(() => concatWavs([makeWav(new Int16Array(2), 16000), makeWav(new Int16Array(2), 22050)])).toThrow();
    expect(() => parseWav(Buffer.from("not a wav file at all, really not"))).toThrow();
  });
});

describe("speech API (mock)", () => {
  const app = createApp();
  let h: Record<string, string>;
  beforeAll(async () => {
    await startTestDb();
    ({ h } = await signUp(app));
  });
  afterAll(stopTestDb);
  afterEach(() => {
    delete process.env.VOICE_ENABLED;
    resetSettings();
  });
  it("transcribes a fixture recording", async () => {
    const res = await request(app).post("/api/speech/transcribe").set(h).field("lang", "hi").attach("audio", fixture("meena_rent.wav"), "a.wav");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ text: "teen hazaar kiraya", provider: "mock" });
  });
  it("unknown audio -> 422 so the UI offers typing; missing file -> 400", async () => {
    const res = await request(app).post("/api/speech/transcribe").set(h).attach("audio", Buffer.from("zzz"), "a.webm");
    expect(res.status).toBe(422);
    expect(res.body.error).toBe("unknown_audio");
    expect((await request(app).post("/api/speech/transcribe").set(h)).status).toBe(400);
  });
  it("synthesizes WAV audio (cached on repeat)", async () => {
    const a = await request(app).post("/api/speech/synthesize").set(h).send({ text: "Namaste", lang: "hi" });
    expect(a.status).toBe(200);
    expect(a.headers["content-type"]).toContain("audio/wav");
    const b = await request(app).post("/api/speech/synthesize").set(h).send({ text: "Namaste", lang: "hi" });
    expect(Buffer.compare(a.body, b.body)).toBe(0);
    expect((await request(app).post("/api/speech/synthesize").set(h).send({ text: "" })).status).toBe(400);
  });
  it("needs a login", async () => {
    expect((await request(app).post("/api/speech/synthesize").send({ text: "Namaste" })).status).toBe(401);
  });
  it("VOICE_ENABLED=false turns voice off everywhere", async () => {
    process.env.VOICE_ENABLED = "false";
    resetSettings();
    const r = await request(app).post("/api/speech/synthesize").set(h).send({ text: "नमस्ते" });
    expect(r.status).toBe(404);
    expect(r.body.error).toBe("voice_disabled");
    expect((await request(app).get("/api/config")).body.voiceEnabled).toBe(false);
  });
});
