import fs from "node:fs";
import path from "node:path";
import type { DB } from "./db.js";
import type { Config } from "./config.js";
import { chunkPages } from "./chunker.js";
import { parsePdf } from "./pdf.js";
import { toBlob, type Embedder } from "./embeddings.js";

export interface DocumentRow {
  id: number;
  name: string;
  version: number;
  page_count: number;
  chunk_count: number;
  size_bytes: number;
  created_at: string;
  updated_at: string;
}

export class IngestError extends Error {
  constructor(message: string, public status = 422) {
    super(message);
  }
}

const PUBLIC_COLS = "id, name, version, page_count, chunk_count, size_bytes, created_at, updated_at";

export function listDocuments(db: DB, userId: number): DocumentRow[] {
  return db.prepare(`SELECT ${PUBLIC_COLS} FROM documents WHERE user_id = ? ORDER BY updated_at DESC, id DESC`).all(userId) as DocumentRow[];
}

/**
 * Parse, chunk and embed `data`, then swap it in inside ONE sqlite transaction.
 * If a document with the same name exists for this user, its chunks are deleted and the
 * row's version is bumped in that same transaction, so no query can ever see old+new chunks
 * or a half-written replacement. Parsing/embedding happen before the transaction (async),
 * and the stored file is swapped after commit.
 */
export async function ingestPdf(
  db: DB,
  cfg: Config,
  embedder: Embedder,
  userId: number,
  name: string,
  data: Buffer,
): Promise<{ document: DocumentRow; replaced: boolean }> {
  if (data.subarray(0, 5).toString("latin1") !== "%PDF-") throw new IngestError("Only PDF files are supported.", 415);

  let pages;
  try {
    pages = await parsePdf(data);
  } catch (e) {
    console.warn("PDF parse failed:", (e as Error)?.message ?? e);
    throw new IngestError("Could not read this PDF (is it corrupted or password-protected?).");
  }
  const chunks = chunkPages(pages);
  if (!chunks.length) throw new IngestError("No extractable text found. Scanned/image-only PDFs are not supported (no OCR).");
  const vectors = await embedder.embed(chunks.map((c) => c.text));

  const userDir = path.join(cfg.uploadDir, String(userId));
  fs.mkdirSync(userDir, { recursive: true });
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const newPath = path.join(userDir, `${stamp}.pdf`);
  fs.writeFileSync(newPath, data);

  let oldPath: string | undefined;
  try {
    const result = db.transaction(() => {
      const existing = db.prepare("SELECT id, version, stored_path FROM documents WHERE user_id = ? AND name = ?").get(userId, name) as
        | { id: number; version: number; stored_path: string }
        | undefined;
      let docId: number;
      if (existing) {
        oldPath = existing.stored_path;
        docId = existing.id;
        db.prepare("DELETE FROM chunks WHERE document_id = ? AND user_id = ?").run(docId, userId);
        db.prepare(
          "UPDATE documents SET version = ?, page_count = ?, chunk_count = ?, size_bytes = ?, stored_path = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?",
        ).run(existing.version + 1, pages.length, chunks.length, data.length, newPath, docId, userId);
      } else {
        docId = Number(
          db.prepare("INSERT INTO documents (user_id, name, page_count, chunk_count, size_bytes, stored_path) VALUES (?, ?, ?, ?, ?, ?)")
            .run(userId, name, pages.length, chunks.length, data.length, newPath).lastInsertRowid,
        );
      }
      const ins = db.prepare("INSERT INTO chunks (document_id, user_id, page, idx, text, embedding) VALUES (?, ?, ?, ?, ?, ?)");
      chunks.forEach((c, i) => ins.run(docId, userId, c.page, i, c.text, toBlob(vectors[i])));
      return { docId, replaced: !!existing };
    })();
    if (oldPath) fs.rmSync(oldPath, { force: true });
    const document = db.prepare(`SELECT ${PUBLIC_COLS} FROM documents WHERE id = ? AND user_id = ?`).get(result.docId, userId) as DocumentRow;
    return { document, replaced: result.replaced };
  } catch (e) {
    fs.rmSync(newPath, { force: true }); // transaction rolled back: nothing references the new file
    throw e;
  }
}

/** Hard delete: chunks, row, and stored file. Returns false if the doc isn't this user's. */
export function deleteDocument(db: DB, userId: number, docId: number): boolean {
  let file: string | undefined;
  const found = db.transaction(() => {
    const row = db.prepare("SELECT stored_path FROM documents WHERE id = ? AND user_id = ?").get(docId, userId) as { stored_path: string } | undefined;
    if (!row) return false;
    file = row.stored_path;
    db.prepare("DELETE FROM chunks WHERE document_id = ? AND user_id = ?").run(docId, userId);
    db.prepare("DELETE FROM documents WHERE id = ? AND user_id = ?").run(docId, userId);
    return true;
  })();
  if (found && file) fs.rmSync(file, { force: true });
  return found;
}
