import { createApp } from "./app.js";
import { connectDb } from "./db/connection.js";
import { getLLM } from "./llm/index.js";
import { ensureIngested } from "./rag/ingest.js";
import { getSettings, productionProblems } from "./settings.js";
import { getSpeech } from "./speech/index.js";

const settings = getSettings();
const problems = productionProblems(settings);
if (problems.length) {
  console.error(`Cannot start in production: ${problems.join("; ")}.`);
  process.exit(1);
}
await connectDb();
console.log(settings.useMemoryDb ? "MongoDB connected (embedded)" : "MongoDB connected (MONGODB_URI)");
const ingest = await ensureIngested();
if (ingest) console.log(`Scheme documents ingested (${ingest.embeddingModel}); missing: ${ingest.missing.join(", ") || "none"}`);
const llm = await getLLM();
// With a real provider, confirm the model against the provider's own /models list (never guessed).
if ("resolveModel" in llm) {
  try {
    const model = await (llm as unknown as { resolveModel(): Promise<string> }).resolveModel();
    const ids = await (llm as unknown as { listModels(): Promise<string[]> }).listModels();
    if (!ids.includes(model)) console.warn(`LLM_MODEL "${model}" is not in the provider's /models list. Available: ${ids.join(", ")}`);
    else console.log(`LLM model: ${model}`);
  } catch (err) {
    console.warn(`Could not check the LLM model list: ${(err as Error).message}`);
  }
}
const ready = () => {
  console.log(
    `Taiyaar API on http://localhost:${settings.port}  LLM=${llm.name} SPEECH=${getSpeech().name} VOICE=${settings.voiceEnabled ? "on" : "off"} PHOTO_QUOTES=${llm.supportsVision ? "on" : "off"}`,
  );
};
if (settings.host) createApp().listen(settings.port, settings.host, ready);
else createApp().listen(settings.port, ready);
