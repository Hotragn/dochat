import type { DB } from "./db.js";
import { cosine, fromBlob, type Embedder } from "./embeddings.js";

export interface Hit {
  chunkId: number;
  documentId: number;
  documentName: string;
  version: number;
  page: number;
  text: string;
  score: number;
}

/** Cosine search over ONLY this user's chunks. user_id is in the WHERE clause of the only query that reads chunks. */
export async function retrieve(db: DB, embedder: Embedder, userId: number, question: string, topK: number): Promise<Hit[]> {
  const [q] = await embedder.embed([question]);
  const rows = db
    .prepare(
      `SELECT c.id AS chunkId, c.document_id AS documentId, d.name AS documentName, d.version AS version,
              c.page AS page, c.text AS text, c.embedding AS embedding
       FROM chunks c JOIN documents d ON d.id = c.document_id AND d.user_id = c.user_id
       WHERE c.user_id = ?`,
    )
    .all(userId) as (Omit<Hit, "score"> & { embedding: Buffer })[];
  return rows
    .map(({ embedding, ...r }) => ({ ...r, score: cosine(q, fromBlob(embedding)) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}
