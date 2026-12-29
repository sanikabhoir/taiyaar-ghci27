/**
 * Embeddings, all local and free:
 *  - MiniLM: Xenova/paraphrase-multilingual-MiniLM-L12-v2 via @xenova/transformers (downloaded once,
 *    then cached in backend/.cache/models and used offline).
 *  - Hash: deterministic character n-gram hashing (no model). Used in tests and when the model is
 *    not downloaded yet. Works for same-script keyword overlap, weaker for cross-language meaning.
 * EMBEDDING_PROVIDER=auto picks MiniLM if it is already cached, else Hash.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { BACKEND_DIR, getSettings } from "../settings.js";

export interface Embedder {
  readonly name: string;
  embed(texts: string[]): Promise<number[][]>;
}

export const MINILM_ID = "Xenova/paraphrase-multilingual-MiniLM-L12-v2";
export const MODEL_CACHE = path.join(BACKEND_DIR, ".cache", "models");

export function normalizeForMatch(s: string): string {
  return s.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
}

export class HashEmbedder implements Embedder {
  readonly name = "hash-ngram-512-v2";
  constructor(private dim = 512) {}

  private vec(text: string): number[] {
    const v = new Array<number>(this.dim).fill(0);
    const t = normalizeForMatch(text);
    const add = (feat: string, w: number) => {
      const h = crypto.createHash("md5").update(feat).digest();
      const idx = h.readUInt32LE(0) % this.dim;
      v[idx] += h[4] & 1 ? w : -w;
    };
    for (const word of t.split(" ")) {
      if (!word) continue;
      add(`w:${word}`, 2);
      const padded = ` ${word} `;
      for (let i = 0; i + 3 <= padded.length; i++) add(`c:${padded.slice(i, i + 3)}`, 1);
    }
    const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
    return v.map((x) => x / norm);
  }

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((t) => this.vec(t));
  }
}

export class MiniLmEmbedder implements Embedder {
  readonly name = MINILM_ID;
  private extractor: ((texts: string[], opts: object) => Promise<{ tolist(): number[][] }>) | null = null;

  constructor(private allowDownload = false) {}

  private async load() {
    if (this.extractor) return this.extractor;
    const t = await import("@xenova/transformers");
    t.env.cacheDir = MODEL_CACHE;
    t.env.allowRemoteModels = this.allowDownload;
    t.env.allowLocalModels = true;
    this.extractor = (await t.pipeline("feature-extraction", MINILM_ID, { quantized: true })) as unknown as typeof this.extractor;
    return this.extractor!;
  }

  async embed(texts: string[]): Promise<number[][]> {
    const ex = await this.load();
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += 16) {
      const res = await ex(texts.slice(i, i + 16), { pooling: "mean", normalize: true });
      out.push(...res.tolist());
    }
    return out;
  }
}

export function miniLmCached(): boolean {
  return fs.existsSync(path.join(MODEL_CACHE, ...MINILM_ID.split("/")));
}

let cached: Embedder | null = null;
export function getEmbedder(): Embedder {
  if (cached) return cached;
  const p = getSettings().embeddingProvider;
  if (p === "minilm") cached = new MiniLmEmbedder(true);
  else if (p === "auto" && miniLmCached()) cached = new MiniLmEmbedder(false);
  else cached = new HashEmbedder();
  return cached;
}
export function setEmbedder(e: Embedder | null): void {
  cached = e;
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}
