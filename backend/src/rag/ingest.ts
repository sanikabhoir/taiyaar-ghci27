/** Ingests the documents listed in data/schemes/sources.yaml into MongoDB (chunks + embeddings). */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { getSettings } from "../settings.js";
import { chunkPages } from "./chunk.js";
import { type Embedder, getEmbedder } from "./embed.js";
import { htmlPages, pdfPages, textPages } from "./extract.js";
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

/** Bump when chunking changes, so stored documents are cut again. */
const CHUNKING = "2";
/** Changes when the file, its title or link, or the chunking changes. */
const hashOf = (doc: SourceDoc, buf: Buffer) => crypto.createHash("sha256").update(JSON.stringify([CHUNKING, doc.title, doc.url, doc.official])).update(buf).digest("hex");

export async function ingestFile(doc: SourceDoc, filePath: string, embedder: Embedder, store: VectorStore): Promise<number> {
  const buf = fs.readFileSync(filePath);
  const pages = filePath.endsWith(".pdf") ? await pdfPages(buf) : filePath.endsWith(".txt") ? textPages(buf.toString("utf8")) : htmlPages(buf.toString("utf8"));
  // dense scanned pages: short pieces, so one rule is not lost among its neighbours
  const chunks = chunkPages(pages, { defaultSection: doc.title, ...(filePath.endsWith(".txt") ? { maxChars: 600 } : {}) });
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
    contentHash: hashOf(doc, buf),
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

const running = new WeakMap<VectorStore, Promise<IngestReport | null>>();

/** Bring the store up to date: documents that are new or changed (or embedded with another model) are loaded. */
export function ensureIngested(embedder = getEmbedder(), store = getStore()): Promise<IngestReport | null> {
  const now = running.get(store) ?? refresh(embedder, store).finally(() => running.delete(store));
  running.set(store, now); // questions that arrive together share one load
  return now;
}

async function refresh(embedder: Embedder, store: VectorStore): Promise<IngestReport | null> {
  const dir = path.join(getSettings().dataDir, "schemes");
  const have = await store.versions();
  const report: IngestReport = { ingested: [], missing: [], embeddingModel: embedder.name };
  for (const doc of listSources(dir)) {
    const p = path.join(dir, doc.file);
    if (!fs.existsSync(p)) report.missing.push(doc.file);
    else if (have[doc.id] !== `${embedder.name}|${currentHash(doc, p)}`) report.ingested.push({ id: doc.id, chunks: await ingestFile(doc, p, embedder, store) });
  }
  return report.ingested.length ? report : null;
}

/** The files do not change while the server runs, so each is read and hashed once. */
const hashes = new Map<string, string>();
function currentHash(doc: SourceDoc, file: string): string {
  const key = `${file}|${doc.title}|${doc.url}`;
  if (!hashes.has(key)) hashes.set(key, hashOf(doc, fs.readFileSync(file)));
  return hashes.get(key)!;
}

/** docId -> Hindi title, for citations shown in Hindi mode. */
export function hindiTitles(dir?: string): Record<string, string> {
  return Object.fromEntries(listSources(dir).map((d) => [d.id, d.title_hi ?? d.title]));
}
