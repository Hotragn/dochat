import type { DB } from "./db.js";
import { cosine, fromBlob, type Embedder } from "./embeddings.js";
import { terms } from "./text.js";

export interface Hit {
  chunkId: number;
  documentId: number;
  documentName: string;
  version: number;
  page: number;
  location: string;
  text: string;
  /** Cosine similarity between question and chunk embeddings (0..1). The refusal bar applies to this. */
  score: number;
  /** IDF-weighted share of the question's terms that appear in the chunk (0..1). Query terms that
   *  appear nowhere in the user's library carry the most weight, so a missing name or figure keeps this low. */
  lexical: number;
  /** How many distinct question terms the chunk contains. */
  matched: number;
  /** Question terms (stemmed, no figures) that appear in none of the searched chunks. Same for every hit. */
  unseen: string[];
}

export interface RetrieveOptions {
  topK: number;
  /** Restrict to one of the user's documents. Still filtered by user_id. */
  documentId?: number;
}

export interface Row {
  chunkId: number;
  documentId: number;
  documentName: string;
  version: number;
  page: number;
  location: string;
  text: string;
  embedding: Buffer | Float32Array;
}

const RRF_K = 60; // standard constant from the reciprocal rank fusion paper
const BM25_K1 = 1.2;
const BM25_B = 0.75;

/**
 * Hybrid ranking over a set of candidate rows that ALREADY belong to one user:
 * dense cosine and BM25 are ranked separately and merged with reciprocal rank fusion.
 * Lexical statistics (document frequency, average length) come only from these rows, so one
 * user's library never influences another user's scores.
 */
export function rank(rows: Row[], qVec: Float32Array, question: string, topK: number, cache?: Map<number, string[]>): Hit[] {
  if (!rows.length) return [];
  const qTerms = [...new Set(terms(question))];
  const docTerms = rows.map((r) => {
    let t = cache?.get(r.chunkId);
    if (!t) {
      t = terms(r.text);
      cache?.set(r.chunkId, t);
    }
    return t;
  });
  const N = rows.length;
  const avgLen = docTerms.reduce((n, t) => n + t.length, 0) / N || 1;
  const df = new Map<string, number>(qTerms.map((t) => [t, 0]));
  const tfs = docTerms.map((toks) => {
    const tf = new Map<string, number>();
    for (const t of toks) if (df.has(t)) tf.set(t, (tf.get(t) ?? 0) + 1);
    for (const t of tf.keys()) df.set(t, df.get(t)! + 1);
    return tf;
  });
  const idf = new Map(qTerms.map((t) => [t, Math.log(1 + (N - df.get(t)! + 0.5) / (df.get(t)! + 0.5))]));
  const idfTotal = qTerms.reduce((s, t) => s + idf.get(t)!, 0);
  const unseen = qTerms.filter((t) => df.get(t) === 0 && !/\d/.test(t));

  const scored = rows.map((r, i) => {
    const tf = tfs[i];
    let bm25 = 0;
    let covered = 0;
    let matched = 0;
    for (const t of qTerms) {
      const f = tf.get(t) ?? 0;
      if (!f) continue;
      matched++;
      covered += idf.get(t)!;
      bm25 += idf.get(t)! * ((f * (BM25_K1 + 1)) / (f + BM25_K1 * (1 - BM25_B + (BM25_B * docTerms[i].length) / avgLen)));
    }
    const vec = r.embedding instanceof Float32Array ? r.embedding : fromBlob(r.embedding);
    const { embedding: _e, ...rest } = r;
    return { ...rest, score: cosine(qVec, vec), lexical: idfTotal ? covered / idfTotal : 0, matched, bm25, unseen };
  });

  const denseRank = new Map([...scored].sort((a, b) => b.score - a.score).map((h, i) => [h.chunkId, i + 1]));
  const lexRank = new Map(scored.filter((h) => h.bm25 > 0).sort((a, b) => b.bm25 - a.bm25).map((h, i) => [h.chunkId, i + 1]));
  const fused = (h: { chunkId: number }) =>
    1 / (RRF_K + denseRank.get(h.chunkId)!) + (lexRank.has(h.chunkId) ? 1 / (RRF_K + lexRank.get(h.chunkId)!) : 0);

  return scored
    // ties (rank 1+2 vs 2+1) go to the chunk holding more of the question's distinctive terms
    .sort((a, b) => fused(b) - fused(a) || b.lexical - a.lexical || b.score - a.score)
    .slice(0, topK)
    .map(({ bm25: _b, ...h }) => ({ ...h, score: Number(h.score.toFixed(4)), lexical: Number(h.lexical.toFixed(4)) }));
}

/**
 * Chunk text never changes for a given id (a new version gets new chunk ids, and AUTOINCREMENT never
 * reuses one), so tokenised chunks can be cached across questions. Bounded; cleared when full.
 */
const termCache = new Map<number, string[]>();
const TERM_CACHE_MAX = 200_000;

/** Search ONLY this user's chunks. user_id is in the WHERE clause of the only query that reads chunks. */
export async function retrieve(db: DB, embedder: Embedder, userId: number, question: string, opts: RetrieveOptions): Promise<Hit[]> {
  const rows = db
    .prepare(
      `SELECT c.id AS chunkId, c.document_id AS documentId, d.name AS documentName, d.version AS version,
              c.page AS page, c.location AS location, c.text AS text, c.embedding AS embedding
       FROM chunks c JOIN documents d ON d.id = c.document_id AND d.user_id = c.user_id
       WHERE c.user_id = ? AND (? IS NULL OR c.document_id = ?)`,
    )
    .all(userId, opts.documentId ?? null, opts.documentId ?? null) as Row[];
  if (!rows.length) return [];
  const [q] = await embedder.embed([question]);
  if (termCache.size > TERM_CACHE_MAX) termCache.clear();
  return rank(rows, q, question, opts.topK, termCache);
}
