/**
 * Lists the model ids the configured AI key can use (GET /models), so LLM_MODEL in .env can be set to a
 * real name instead of a guess. Prints model ids only; the key is never printed.
 *   npm run llm:models -w backend
 */
import { GrokLLM, pickModel } from "../llm/grok.js";
import { getSettings } from "../settings.js";

const s = getSettings();
if (!s.llmEndpoint) {
  console.error("No XAI_API_KEY, GROK_API_KEY or GROQ_API_KEY in .env.");
  process.exit(1);
}
const llm = new GrokLLM(s.llmEndpoint, s.llmModel, s.llmVisionModel);
const ids = await llm.listModels();
console.log(`${s.llmEndpoint.vendor} (${s.llmEndpoint.baseUrl}) models:`);
for (const id of ids.sort()) console.log(`  ${id}`);
console.log(`\nSuggested LLM_MODEL=${pickModel(s.llmEndpoint.vendor, ids) ?? "(none)"}`);
if (s.llmModel && !ids.includes(s.llmModel)) console.log(`Current LLM_MODEL "${s.llmModel}" is NOT in this list.`);
