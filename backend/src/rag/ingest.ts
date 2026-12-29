/** Ingests the documents listed in data/schemes/sources.yaml into MongoDB (chunks + embeddings). */
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { getSettings } from "../settings.js";
import { chunkPages } from "./chunk.js";
import { type Embedder, getEmbedder } from "./embed.js";
import { htmlPages, pdfPages } from "./extract.js";
import { getStore, type StoredChunk, type VectorStore } from "./store.js";

export interface SourceDoc {
  file: string;
  id: string;
  title: string;
  title_hi?: string;
  url: string;
  official: boolean;
}

export interface IngestReport {
  ingested: Array<{ id: string; chunks: number }>;
  missing: string[];
  embeddingModel: string;
}

export function listSources(dir = path.join(getSettings().dataDir, "schemes")): SourceDoc[] {
  const file = path.join(dir, "sources.yaml");
  if (!fs.existsSync(file)) return [];
  return (YAML.parse(fs.readFileSync(file, "utf8")) as { documents: SourceDoc[] }).documents ?? [];
}

export async function ingestFile(doc: SourceDoc, filePath: string, embedder: Embedder, store: VectorStore): Promise<number> {
  const buf = fs.readFileSync(filePath);
  const pages = filePath.endsWith(".pdf") ? await pdfPages(buf) : htmlPages(buf.toString("utf8"));
  const chunks = chunkPages(pages, { defaultSection: doc.title });
  const vectors = await embedder.embed(chunks.map((c) => `${c.section}\n${c.text}`));
  const stored: StoredChunk[] = chunks.map((c, i) => ({
    docId: doc.id,
    docTitle: doc.title,
    sourceUrl: doc.url,
    official: doc.official,
    section: c.section,
    page: c.page,
    text: c.text,
    embedding: vectors[i],
    embeddingModel: embedder.name,
  }));
  await store.replaceDoc(doc.id, stored);
  return stored.length;
}

export async function ingestAll(dir = path.join(getSettings().dataDir, "schemes"), embedder = getEmbedder(), store = getStore()): Promise<IngestReport> {
  const report: IngestReport = { ingested: [], missing: [], embeddingModel: embedder.name };
  for (const doc of listSources(dir)) {
    const p = path.join(dir, doc.file);
    if (!fs.existsSync(p)) {
      report.missing.push(doc.file);
      continue;
    }
    report.ingested.push({ id: doc.id, chunks: await ingestFile(doc, p, embedder, store) });
  }
  return report;
}

/** Ingest if the store is empty or was built with a different embedding model. */
export async function ensureIngested(embedder = getEmbedder(), store = getStore()): Promise<IngestReport | null> {
  const models = await store.models();
  if ((await store.count()) > 0 && models.length === 1 && models[0] === embedder.name) return null;
  return ingestAll(undefined, embedder, store);
}

/** docId -> Hindi title, for citations shown in Hindi mode. */
export function hindiTitles(dir?: string): Record<string, string> {
  return Object.fromEntries(listSources(dir).map((d) => [d.id, d.title_hi ?? d.title]));
}
