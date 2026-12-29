/**
 * The API server. The port opens first, so the host's health check passes at once; requests that need the
 * database wait for it (see createApp). If the database cannot be reached the process stops, and the host starts it again.
 */
import { createApp } from "./app.js";
import { connectDb } from "./db/connection.js";
import { getLLM } from "./llm/index.js";
import type { LLMProvider } from "./llm/types.js";
import { ensureIngested } from "./rag/ingest.js";
import { getSettings, productionProblems } from "./settings.js";
import { getSpeech } from "./speech/index.js";

const settings = getSettings();
const problems = productionProblems(settings);
if (problems.length) {
  console.error(`Cannot start in production: ${problems.join("; ")}.`);
  process.exit(1);
}

async function start(): Promise<void> {
  await connectDb();
  console.log(settings.useMemoryDb ? "MongoDB connected (embedded)" : "MongoDB connected (MONGODB_URI)");
}

/** With a real provider, confirm the model against the provider's own /models list (never guessed). */
async function checkModel(llm: LLMProvider): Promise<void> {
  if (!("resolveModel" in llm)) return;
  const real = llm as unknown as { resolveModel(): Promise<string>; listModels(): Promise<string[]> };
  try {
    const model = await real.resolveModel();
    const ids = await real.listModels();
    if (!ids.includes(model)) console.warn(`LLM_MODEL "${model}" is not in the provider's /models list. Available: ${ids.join(", ")}`);
    else console.log(`LLM model: ${model}`);
  } catch (err) {
    console.warn(`Could not check the LLM model list: ${(err as Error).message}`);
  }
}

const ready = start();
const app = createApp({ ready });
const listening = () => console.log(`Taiyaar API on http://localhost:${settings.port}`);
if (settings.host) app.listen(settings.port, settings.host, listening);
else app.listen(settings.port, listening);

try {
  await ready;
} catch (err) {
  console.error(`The database could not be reached: ${(err as Error).name}`); // the message can hold the address
  process.exit(1);
}
const llm = await getLLM();
console.log(`LLM=${llm.name} SPEECH=${getSpeech().name} VOICE=${settings.voiceEnabled ? "on" : "off"} PHOTO_QUOTES=${llm.supportsVision ? "on" : "off"}`);
await Promise.all([
  checkModel(llm),
  // a question asked meanwhile shares this load (see ensureIngested)
  ensureIngested().then(
    (r) => r && console.log(`Scheme documents loaded: ${r.ingested.map((d) => d.id).join(", ")} (${r.embeddingModel}); missing: ${r.missing.join(", ") || "none"}`),
    (err: Error) => console.warn(`Loading the scheme documents failed: ${err.message}`),
  ),
]);
