import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { DB } from "./db.js";
import type { Config } from "./config.js";
import { chunkPages, type PageText } from "./chunker.js";
import { parsePdf, PdfError } from "./pdf.js";
import { decodeText, splitTextDoc, TextDocError } from "./textdoc.js";
import { toBlob, type Embedder } from "./embeddings.js";
import { candidateQuestions, findHeadings } from "./outline.js";
import { rank, type Row } from "./retrieval.js";
import { buildAnswer } from "./answer.js";

const SUGGESTION_MARGIN = 0.03;

export type DocKind = "pdf" | "text" | "markdown";

export interface DocumentRow {
  id: number;
  name: string;
  kind: DocKind;
  version: number;
  page_count: number;
  chunk_count: number;
  size_bytes: number;
  created_at: string;
  updated_at: string;
  outline: string[];
  suggestions: string[];
}

export class IngestError extends Error {
  constructor(message: string, public status = 422) {
    super(message);
  }
}

const PUBLIC_COLS = "id, name, kind, version, page_count, chunk_count, size_bytes, created_at, updated_at, outline, suggestions";
const parseRow = (r: any): DocumentRow => ({ ...r, outline: JSON.parse(r.outline || "[]"), suggestions: JSON.parse(r.suggestions || "[]") });

export function listDocuments(db: DB, userId: number): DocumentRow[] {
  return (db.prepare(`SELECT ${PUBLIC_COLS} FROM documents WHERE user_id = ? ORDER BY updated_at DESC, id DESC`).all(userId) as any[]).map(parseRow);
}

export function getDocument(db: DB, userId: number, docId: number): DocumentRow | undefined {
  const r = db.prepare(`SELECT ${PUBLIC_COLS} FROM documents WHERE id = ? AND user_id = ?`).get(docId, userId);
  return r ? parseRow(r) : undefined;
}

export const SUMMARY_SUGGESTION = "What is this document about?";

/** Decide the kind from the file name and the bytes. The name alone is never trusted for PDFs. */
export function detectKind(name: string, data: Buffer): DocKind {
  const ext = path.extname(name).toLowerCase();
  const isPdf = data.subarray(0, 1024).includes("%PDF-");
  if (ext === ".pdf" || (!ext && isPdf)) {
    if (!isPdf) throw new IngestError("This file is named .pdf but is not a PDF. Export it as a PDF and upload it again.", 415);
    return "pdf";
  }
  if (ext === ".txt" || ext === ".text") return "text";
  if (ext === ".md" || ext === ".markdown") return "markdown";
  throw new IngestError("Unsupported file type. Upload a PDF, a plain text (.txt) or a Markdown (.md) file.", 415);
}

/** Purge saved chat turns that quoted this document (or were scoped to it). Call inside a transaction. */
function purgeHistory(db: DB, userId: number, docId: number) {
  db.prepare(
    `DELETE FROM chat_turns WHERE user_id = ? AND (document_id = ? OR id IN
       (SELECT turn_id FROM chat_turn_docs WHERE user_id = ? AND document_id = ?))`,
  ).run(userId, docId, userId, docId);
}

// One ingest at a time per process: embedding is CPU-bound, and parallel uploads would starve questions.
let queue: Promise<unknown> = Promise.resolve();
const serial = <T>(fn: () => Promise<T>): Promise<T> => {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
};

export interface IngestResult {
  document: DocumentRow;
  replaced: boolean;
  unchanged: boolean;
  warning?: string;
}

/**
 * Parse, chunk and embed `data`, then swap it in inside ONE sqlite transaction.
 * If a document with the same name exists for this user, its chunks (and history turns that quoted it)
 * are deleted and the row's version is bumped in that same transaction, so no query can ever see
 * old+new chunks or a half-written replacement. Parsing/embedding happen before the transaction,
 * and the stored file is swapped after commit.
 */
export function ingestDocument(db: DB, cfg: Config, embedder: Embedder, userId: number, name: string, data: Buffer): Promise<IngestResult> {
  return serial(() => ingest(db, cfg, embedder, userId, name, data));
}

async function ingest(db: DB, cfg: Config, embedder: Embedder, userId: number, name: string, data: Buffer): Promise<IngestResult> {
  const kind = detectKind(name, data);
  const sha256 = crypto.createHash("sha256").update(data).digest("hex");
  const same = db.prepare("SELECT id FROM documents WHERE user_id = ? AND name = ? AND sha256 = ?").get(userId, name, sha256) as { id: number } | undefined;
  if (same) return { document: getDocument(db, userId, same.id)!, replaced: false, unchanged: true };

  let pages: PageText[];
  try {
    pages = kind === "pdf" ? await parsePdf(data, cfg.maxPages) : splitTextDoc(decodeText(data), kind);
  } catch (e) {
    if (e instanceof PdfError || e instanceof TextDocError) throw new IngestError(e.message, e.status);
    throw e;
  }
  const chunks = chunkPages(pages);
  const textChars = chunks.reduce((n, c) => n + c.text.replace(/\s/g, "").length, 0);
  if (!chunks.length || textChars < 20)
    throw new IngestError(
      kind === "pdf"
        ? "No readable text was found in this PDF. It is probably a scan or images of pages; this app does not do OCR yet. Upload a PDF with selectable text."
        : "This file has no text to search (it is empty or nearly empty).",
    );
  let warning: string | undefined;
  if (kind === "pdf") {
    const blank = pages.filter((p) => p.text.replace(/\s/g, "").length < 15).length;
    if (blank && blank >= pages.length * 0.2)
      warning = `${blank} of ${pages.length} pages had no readable text (probably scanned images). Questions about those pages cannot be answered.`;
  }

  const vectors = await embedder.embed(chunks.map((c) => c.text));
  const headings = findHeadings(pages, kind);
  const suggestions = await suggest(embedder, cfg, headings, chunks.map((c, i) => ({ ...c, vec: vectors[i] })), name);

  const userDir = path.join(cfg.uploadDir, String(userId));
  fs.mkdirSync(userDir, { recursive: true });
  const stamp = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
  const newPath = path.join(userDir, `${stamp}.${kind === "pdf" ? "pdf" : kind === "markdown" ? "md" : "txt"}`);
  fs.writeFileSync(newPath, data);

  let oldPath: string | undefined;
  try {
    const result = db.transaction(() => {
      const existing = db.prepare("SELECT id, version, stored_path FROM documents WHERE user_id = ? AND name = ?").get(userId, name) as
        | { id: number; version: number; stored_path: string }
        | undefined;
      let docId: number;
      const meta = [kind, sha256, JSON.stringify(headings), JSON.stringify(suggestions)];
      if (existing) {
        oldPath = existing.stored_path;
        docId = existing.id;
        db.prepare("DELETE FROM chunks WHERE document_id = ? AND user_id = ?").run(docId, userId);
        purgeHistory(db, userId, docId);
        db.prepare(
          `UPDATE documents SET version = ?, page_count = ?, chunk_count = ?, size_bytes = ?, stored_path = ?,
             kind = ?, sha256 = ?, outline = ?, suggestions = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?`,
        ).run(existing.version + 1, pages.length, chunks.length, data.length, newPath, ...meta, docId, userId);
      } else {
        docId = Number(
          db.prepare(
            `INSERT INTO documents (user_id, name, page_count, chunk_count, size_bytes, stored_path, kind, sha256, outline, suggestions)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(userId, name, pages.length, chunks.length, data.length, newPath, ...meta).lastInsertRowid,
        );
      }
      const ins = db.prepare("INSERT INTO chunks (document_id, user_id, page, location, idx, text, embedding) VALUES (?, ?, ?, ?, ?, ?, ?)");
      chunks.forEach((c, i) => ins.run(docId, userId, c.page, c.location, i, c.text, toBlob(vectors[i])));
      return { docId, replaced: !!existing };
    })();
    if (oldPath) fs.rmSync(oldPath, { force: true });
    return { document: getDocument(db, userId, result.docId)!, replaced: result.replaced, unchanged: false, ...(warning ? { warning } : {}) };
  } catch (e) {
    fs.rmSync(newPath, { force: true }); // transaction rolled back: nothing references the new file
    throw e;
  }
}

/**
 * Starter questions for someone who does not know what is in the file. Built from the document's own
 * headings, and kept only if the normal retrieval gate would answer them from this document.
 */
async function suggest(embedder: Embedder, cfg: Config, headings: string[], chunks: { page: number; location: string; text: string; vec: Float32Array }[], name: string): Promise<string[]> {
  const cands = candidateQuestions(headings);
  if (!cands.length) return [SUMMARY_SUGGESTION];
  const spread = cands.length <= 6 ? cands : Array.from({ length: 6 }, (_, i) => cands[Math.floor((i * cands.length) / 6)]);
  const qv = await embedder.embed(spread);
  const rows: Row[] = chunks.map((c, i) => ({ chunkId: i, documentId: 0, documentName: name, version: 1, page: c.page, location: c.location, text: c.text, embedding: c.vec }));
  // Checked through the same answer path a click takes, with a small margin: a question embedded in a
  // batch scores a hair differently from the same question asked alone, and a suggestion sitting right
  // at the bar came back as a refusal when clicked.
  const strict = { ...cfg, similarityThreshold: cfg.similarityThreshold + SUGGESTION_MARGIN };
  const ok: string[] = [];
  for (const [i, q] of spread.entries()) {
    const a = await buildAnswer(q, rank(rows, qv[i], q, cfg.topK), strict, null);
    if (a.found && !a.note) ok.push(q);
  }
  return [SUMMARY_SUGGESTION, ...ok.slice(0, 3)];
}

/** Hard delete: chunks, row, stored file, and saved answers that quoted it. False if not this user's. */
export function deleteDocument(db: DB, userId: number, docId: number): boolean {
  let file: string | undefined;
  const found = db.transaction(() => {
    const row = db.prepare("SELECT stored_path FROM documents WHERE id = ? AND user_id = ?").get(docId, userId) as { stored_path: string } | undefined;
    if (!row) return false;
    file = row.stored_path;
    purgeHistory(db, userId, docId);
    db.prepare("DELETE FROM chunks WHERE document_id = ? AND user_id = ?").run(docId, userId);
    db.prepare("DELETE FROM documents WHERE id = ? AND user_id = ?").run(docId, userId);
    return true;
  })();
  if (found && file) fs.rmSync(file, { force: true });
  return found;
}

/** Chunks chosen to give an overview: the opening chunk plus chunks spread across each document. */
export function overviewRows(db: DB, userId: number, documentId: number | undefined, perDoc = 3, maxDocs = 4): Row[] {
  const docs = (documentId
    ? db.prepare("SELECT id FROM documents WHERE id = ? AND user_id = ?").all(documentId, userId)
    : db.prepare("SELECT id FROM documents WHERE user_id = ? ORDER BY updated_at DESC, id DESC LIMIT ?").all(userId, maxDocs)) as { id: number }[];
  const out: Row[] = [];
  for (const { id } of docs) {
    const rows = db
      .prepare(
        `SELECT c.id AS chunkId, c.document_id AS documentId, d.name AS documentName, d.version AS version,
                c.page AS page, c.location AS location, c.text AS text, c.embedding AS embedding
         FROM chunks c JOIN documents d ON d.id = c.document_id AND d.user_id = c.user_id
         WHERE c.user_id = ? AND c.document_id = ? ORDER BY c.idx`,
      )
      .all(userId, id) as Row[];
    const n = documentId ? perDoc + 1 : perDoc;
    const picks = new Set<number>();
    for (let i = 0; i < n && i < rows.length; i++) picks.add(Math.floor((i * rows.length) / n));
    for (const i of [...picks].sort((a, b) => a - b)) out.push(rows[i]);
  }
  return out;
}
