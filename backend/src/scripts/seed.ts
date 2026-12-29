/**
 * npm run seed: ingest scheme documents into MongoDB (chunks + local embeddings).
 * EMBEDDING_PROVIDER=minilm downloads the multilingual model once (then it works offline).
 */
import { connectDb, disconnectDb } from "../db/connection.js";
import { ingestAll } from "../rag/ingest.js";

await connectDb();
const report = await ingestAll();
console.log(`Embedding model: ${report.embeddingModel}`);
for (const d of report.ingested) console.log(`  ingested ${d.id}: ${d.chunks} chunks`);
if (report.missing.length) {
  console.log(`  MISSING (see data/schemes/README.md): ${report.missing.join(", ")}`);
}
await disconnectDb();
