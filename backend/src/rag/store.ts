/**
 * Vector stores over the SchemeChunk collection in MongoDB.
 *  - LocalCosineStore (default, VECTOR_STORE=local): loads the (small) corpus and ranks in Node.
 *  - AtlasVectorStore (VECTOR_STORE=atlas): MongoDB Atlas Vector Search ($vectorSearch) using the
 *    index named by ATLAS_VECTOR_INDEX (default "scheme_chunks_vector", path "embedding").
 * Both blend the vector score with a keyword-overlap score so exact scheme terms count.
 */
import { SchemeChunk } from "../db/models.js";
import { cosine, getEmbedder, normalizeForMatch } from "./embed.js";

export interface StoredChunk {
  docId: string;
  docTitle: string;
  sourceUrl: string;
  official: boolean;
  section: string;
  page: number | null;
  text: string;
  embedding: number[];
  embeddingModel: string;
  /** Version of the source file these chunks were made from. */
  contentHash?: string;
}

export interface Hit {
  chunk: Omit<StoredChunk, "embedding">;
  score: number;
  vectorScore: number;
  keywordScore: number;
}

export interface VectorStore {
  replaceDoc(docId: string, chunks: StoredChunk[]): Promise<void>;
  /** docIds: only chunks of these documents (e.g. the scheme she asks about). */
  search(query: string, vector: number[], k: number, docIds?: string[]): Promise<Hit[]>;
  count(): Promise<number>;
  /** Documents that have chunks in the store. */
  docIds(): Promise<string[]>;
  models(): Promise<string[]>;
  /** docId -> "embedding model|version of the file" of what is stored. */
  versions(): Promise<Record<string, string>>;
}

const STOP = new Set("ka ki ke kya hai hain mein me se ko kitna kitne kitni kaise kab kaun the a an of to in is for and or what how which are be on by with this that kya hai kaun koi liye kar sakta sakti hoon main mujhe chahiye".split(" ").concat("क्या है हैं में के की का को से लिए कोई कौन सी सा होता होती होते करनी करना कर सकता सकती चाहिए और या मैं मुझे यह वह".split(" ")));

export function keywordScore(query: string, text: string): number {
  const q = [...new Set(normalizeForMatch(query).split(" ").filter((w) => w.length > 2 && !STOP.has(w)))];
  if (!q.length) return 0;
  const t = ` ${normalizeForMatch(text)} `;
  let hit = 0;
  for (const w of q) {
    if (t.includes(` ${w} `)) hit += 1;
    else if (w.length >= 5 && t.includes(w.slice(0, -1))) hit += 0.6; // kishore ~ kishor
  }
  return hit / q.length;
}

const blend = (v: number, k: number) => 0.6 * v + 0.4 * k;

export class LocalCosineStore implements VectorStore {
  private cache: StoredChunk[] | null = null;

  /** embeddingModel: use only this model's chunks, so servers with different models can share one database. */
  constructor(private embeddingModel?: string) {}

  private get own() {
    return this.embeddingModel ? { embeddingModel: this.embeddingModel } : {};
  }

  async replaceDoc(docId: string, chunks: StoredChunk[]) {
    await SchemeChunk.deleteMany({ docId, ...this.own });
    if (chunks.length) await SchemeChunk.insertMany(chunks);
    this.cache = null;
  }

  private async all(): Promise<StoredChunk[]> {
    if (!this.cache) this.cache = await SchemeChunk.find(this.own).lean<StoredChunk[]>();
    return this.cache;
  }

  async search(query: string, vector: number[], k: number, docIds?: string[]): Promise<Hit[]> {
    const pool = (await this.all()).filter((c) => !docIds || docIds.includes(c.docId));
    const hits = pool.map((c) => {
      const vectorScore = cosine(vector, c.embedding);
      const kw = keywordScore(query, `${c.section} ${c.text}`);
      const { embedding: _e, ...chunk } = c;
      return { chunk, vectorScore, keywordScore: kw, score: blend(vectorScore, kw) };
    });
    return hits.sort((a, b) => b.score - a.score).slice(0, k);
  }

  async count() {
    return SchemeChunk.countDocuments(this.own);
  }

  async docIds() {
    return [...new Set((await this.all()).map((c) => c.docId))];
  }

  async versions() {
    const rows = await SchemeChunk.aggregate<{ _id: string; v: string }>([
      { $match: this.own },
      { $group: { _id: "$docId", v: { $max: { $concat: ["$embeddingModel", "|", { $ifNull: ["$contentHash", ""] }] } } } },
    ]);
    return Object.fromEntries(rows.map((r) => [r._id, r.v]));
  }

  async models() {
    return (await SchemeChunk.distinct("embeddingModel", this.own)) as string[];
  }
}

export class AtlasVectorStore extends LocalCosineStore {
  constructor(private index = process.env.ATLAS_VECTOR_INDEX || "scheme_chunks_vector") {
    super();
  }

  async search(query: string, vector: number[], k: number, docIds?: string[]): Promise<Hit[]> {
    const limit = docIds ? k * 10 : k * 3; // filtered after the vector search, so fetch more
    const rows = await SchemeChunk.aggregate<StoredChunk & { vs: number }>([
      { $vectorSearch: { index: this.index, path: "embedding", queryVector: vector, numCandidates: Math.max(100, limit * 5), limit } },
      { $addFields: { vs: { $meta: "vectorSearchScore" } } },
      { $project: { embedding: 0 } },
    ]);
    return rows
      .filter((r) => !docIds || docIds.includes(r.docId))
      .map(({ vs, ...chunk }) => {
        const kw = keywordScore(query, `${chunk.section} ${chunk.text}`);
        return { chunk, vectorScore: vs, keywordScore: kw, score: blend(vs, kw) };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
  }
}

let cached: VectorStore | null = null;
export function getStore(): VectorStore {
  if (!cached) cached = process.env.VECTOR_STORE === "atlas" ? new AtlasVectorStore() : new LocalCosineStore(getEmbedder().name);
  return cached;
}
export function setStore(s: VectorStore | null) {
  cached = s;
}
