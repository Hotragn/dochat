import fs from "node:fs";
import path from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import cookieParser from "cookie-parser";
import multer from "multer";
import { answerMode, type Config } from "./config.js";
import type { DB } from "./db.js";
import { EmbedderUnavailable, type Embedder } from "./embeddings.js";
import { checkPassword, clearSession, hashPassword, requireAuth, setSession } from "./auth.js";
import { deleteDocument, getDocument, IngestError, ingestDocument, listDocuments, overviewRows } from "./documents.js";
import { rank, retrieve, type Hit } from "./retrieval.js";
import { buildAnswer, isFollowUp, isRelevant, isSummaryQuestion, ollamaGenerate, type Answer, type Generator } from "./answer.js";
import { rateLimit } from "./ratelimit.js";
import { findSamplesDir, listSamples } from "./samples.js";

export interface Deps {
  cfg: Config;
  db: DB;
  embedder: Embedder;
  generate?: Generator | null;
  samplesDir?: string | null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_QUESTION = 2000;
const HISTORY_LIMIT = 100;

/** Headers for a JSON-only API: nothing here should ever be framed, sniffed or rendered as a page. */
function securityHeaders(cfg: Config) {
  return (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    res.setHeader("Cache-Control", "no-store");
    if (cfg.production) res.setHeader("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
    next();
  };
}

export function createApp({ cfg, db, embedder, generate = ollamaGenerate, samplesDir = findSamplesDir() }: Deps) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", cfg.trustProxy);
  app.use(securityHeaders(cfg));
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());
  const auth = requireAuth(cfg);
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: cfg.maxUploadBytes, files: 1 } });
  const byIp = (req: Request) => req.ip ?? "unknown";
  const byUser = (req: Request) => `u${req.userId}`;
  const authLimit = rateLimit("auth", cfg.rate.auth, byIp);
  const uploadLimit = rateLimit("upload", cfg.rate.upload, byUser);
  const chatLimit = rateLimit("chat", cfg.rate.chat, byUser);

  // Ollama reachability is checked at most every 30s so health checks stay cheap.
  let ollamaProbe: { at: number; reachable: boolean } | null = null;
  app.get("/api/health", async (_req, res) => {
    const mode = answerMode(cfg);
    const body: Record<string, unknown> = { ok: true, answers: mode, embeddings: "Xenova/all-MiniLM-L6-v2 (local)" };
    if (mode === "ollama") {
      if (!ollamaProbe || Date.now() - ollamaProbe.at > 30_000) {
        const reachable = await fetch(`${cfg.ollamaHost}/api/tags`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);
        ollamaProbe = { at: Date.now(), reachable };
      }
      body.ollama = { model: cfg.ollamaModel, reachable: ollamaProbe.reachable };
      if (!ollamaProbe.reachable) body.note = "Ollama is configured but not reachable; answers fall back to cited excerpts.";
    }
    res.json(body);
  });

  // ---- auth ----
  const credentials = (req: Request) => {
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const password = String(req.body?.password ?? "");
    return { email, password };
  };

  app.post("/api/auth/signup", authLimit, async (req, res, next) => {
    try {
      const { email, password } = credentials(req);
      if (!EMAIL.test(email) || email.length > 254) return void res.status(400).json({ error: "Enter a valid email address." });
      if (password.length < 8 || password.length > 72) return void res.status(400).json({ error: "Password must be 8-72 characters." });
      if (db.prepare("SELECT 1 FROM users WHERE email = ?").get(email)) return void res.status(409).json({ error: "An account with this email already exists." });
      const id = Number(db.prepare("INSERT INTO users (email, password_hash) VALUES (?, ?)").run(email, await hashPassword(password)).lastInsertRowid);
      setSession(res, cfg, id);
      res.status(201).json({ user: { id, email } });
    } catch (e) { next(e); }
  });

  app.post("/api/auth/login", authLimit, async (req, res, next) => {
    try {
      const { email, password } = credentials(req);
      const u = db.prepare("SELECT id, email, password_hash FROM users WHERE email = ?").get(email) as { id: number; email: string; password_hash: string } | undefined;
      if (!u || !(await checkPassword(password, u.password_hash))) return void res.status(401).json({ error: "Incorrect email or password." });
      setSession(res, cfg, u.id);
      res.json({ user: { id: u.id, email: u.email } });
    } catch (e) { next(e); }
  });

  app.post("/api/auth/logout", (_req, res) => {
    clearSession(res, cfg);
    res.json({ ok: true });
  });

  app.get("/api/auth/me", auth, (req, res) => {
    const u = db.prepare("SELECT id, email FROM users WHERE id = ?").get(req.userId!) as { id: number; email: string } | undefined;
    if (!u) return void res.status(401).json({ error: "Not signed in." });
    res.json({ user: u });
  });

  // ---- documents (every query below is keyed by req.userId) ----
  app.get("/api/documents", auth, (req, res) => {
    res.json({ documents: listDocuments(db, req.userId!) });
  });

  app.get("/api/documents/:id", auth, (req, res) => {
    const doc = getDocument(db, req.userId!, Number(req.params.id));
    if (!doc) return void res.status(404).json({ error: "Document not found." });
    res.json({ document: doc });
  });

  const ingestAndReply = async (req: Request, res: Response, name: string, data: Buffer) => {
    const r = await ingestDocument(db, cfg, embedder, req.userId!, name, data);
    res.status(r.replaced || r.unchanged ? 200 : 201).json(r);
  };

  app.post("/api/documents", auth, uploadLimit, upload.single("file"), async (req, res, next) => {
    try {
      if (!req.file) return void res.status(400).json({ error: "Attach a file in the 'file' field." });
      // Strip any path component a client might send; the name is only a label, never a filesystem path.
      const name = (req.file.originalname.split(/[\\/]/).pop() ?? "").normalize("NFC").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 200);
      if (!name) return void res.status(400).json({ error: "File needs a name." });
      if (!req.file.size) return void res.status(422).json({ error: "This file is empty." });
      await ingestAndReply(req, res, name, req.file.buffer);
    } catch (e) { next(e); }
  });

  app.delete("/api/documents/:id", auth, (req, res) => {
    const id = Number(req.params.id);
    // 404 (not 403) for other users' documents, so ids can't be probed.
    if (!Number.isInteger(id) || !deleteDocument(db, req.userId!, id)) return void res.status(404).json({ error: "Document not found." });
    res.json({ ok: true });
  });

  // ---- bundled sample documents (copied into the caller's own library; same rules as uploads) ----
  app.get("/api/samples", auth, (_req, res) => {
    res.json({ samples: samplesDir ? listSamples(samplesDir).map(({ file: _f, ...s }) => s) : [] });
  });

  app.post("/api/documents/sample", auth, uploadLimit, async (req, res, next) => {
    try {
      const sample = samplesDir ? listSamples(samplesDir).find((s) => s.name === String(req.body?.name ?? "")) : undefined;
      if (!sample) return void res.status(404).json({ error: "Sample not found." });
      await ingestAndReply(req, res, sample.name, fs.readFileSync(path.join(samplesDir!, sample.file)));
    } catch (e) { next(e); }
  });

  // ---- chat ----
  app.post("/api/chat", auth, chatLimit, async (req, res, next) => {
    try {
      const userId = req.userId!;
      const question = String(req.body?.question ?? "").replace(/\s+/g, " ").trim();
      if (!question) return void res.status(400).json({ error: "Ask a question." });
      if (question.length > MAX_QUESTION) return void res.status(400).json({ error: `Question is too long (max ${MAX_QUESTION} characters).` });
      const previous = String(req.body?.previousQuestion ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_QUESTION);
      let documentId: number | undefined;
      if (req.body?.documentId !== undefined && req.body?.documentId !== null) {
        documentId = Number(req.body.documentId);
        if (!Number.isInteger(documentId) || !getDocument(db, userId, documentId)) return void res.status(404).json({ error: "Document not found." });
      }

      const hasDocs = !!db.prepare("SELECT 1 FROM documents WHERE user_id = ?").get(userId);
      let answer: Answer;
      if (!hasDocs) {
        answer = { answer: "You have no documents yet. Upload a PDF, text or Markdown file (or try a sample) and ask again.", found: false, mode: "refusal", citations: [] };
      } else if (isSummaryQuestion(question)) {
        const rows = overviewRows(db, userId, documentId);
        const [q] = await embedder.embed([question]);
        // keep document order (not similarity order) so the overview reads like the document
        const hits = rank(rows, q, question, rows.length).sort((a, b) => rows.findIndex((r) => r.chunkId === a.chunkId) - rows.findIndex((r) => r.chunkId === b.chunkId));
        answer = await buildAnswer(question, hits, cfg, generate, { overview: true });
      } else {
        let hits: Hit[] = await retrieve(db, embedder, userId, question, { topK: cfg.topK, documentId });
        let asked = question;
        // Follow-ups ("and when is it due?") borrow the previous question only if the question cannot be
        // answered on its own (nothing relevant, or it uses a word the documents never mention), so a
        // self-contained question is never steered by history.
        if (previous && isFollowUp(question) && (!hits.some((h) => isRelevant(h, cfg)) || hits[0].unseen.length > 0)) {
          const merged = await retrieve(db, embedder, userId, `${previous} ${question}`, { topK: cfg.topK, documentId });
          if (merged.some((h) => isRelevant(h, cfg))) {
            hits = merged;
            asked = `${previous} ${question}`; // pick answer lines with the context the user had in mind
          }
        }
        answer = await buildAnswer(asked, hits, cfg, generate);
      }
      answer.turnId = saveTurn(db, userId, question, answer, documentId);
      res.json(answer);
    } catch (e) { next(e); }
  });

  app.get("/api/chat/history", auth, (req, res) => {
    const rows = db
      .prepare("SELECT id, question, answer_json, document_id, created_at FROM chat_turns WHERE user_id = ? ORDER BY id DESC LIMIT ?")
      .all(req.userId!, HISTORY_LIMIT) as { id: number; question: string; answer_json: string; document_id: number | null; created_at: string }[];
    res.json({
      turns: rows.reverse().map((r) => ({ id: r.id, question: r.question, answer: { ...JSON.parse(r.answer_json), turnId: r.id }, documentId: r.document_id, created_at: r.created_at })),
    });
  });

  app.delete("/api/chat/history", auth, (req, res) => {
    const n = db.prepare("DELETE FROM chat_turns WHERE user_id = ?").run(req.userId!).changes;
    res.json({ ok: true, deleted: n });
  });

  app.delete("/api/chat/history/:id", auth, (req, res) => {
    const n = db.prepare("DELETE FROM chat_turns WHERE id = ? AND user_id = ?").run(Number(req.params.id), req.userId!).changes;
    if (!n) return void res.status(404).json({ error: "Not found." });
    res.json({ ok: true });
  });

  app.use("/api", (_req, res) => void res.status(404).json({ error: "Not found." }));

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof IngestError) return void res.status(err.status).json({ error: err.message });
    if (err instanceof EmbedderUnavailable) return void res.status(503).json({ error: err.message });
    if (err instanceof multer.MulterError)
      return void res
        .status(err.code === "LIMIT_FILE_SIZE" ? 413 : 400)
        .json({ error: err.code === "LIMIT_FILE_SIZE" ? `File is too large (limit ${Math.round(cfg.maxUploadBytes / 1048576)} MB).` : "Upload one file at a time in the 'file' field." });
    if (err?.type === "entity.parse.failed") return void res.status(400).json({ error: "Invalid JSON." });
    if (err?.type === "entity.too.large") return void res.status(413).json({ error: "Request is too large." });
    console.error(err);
    res.status(500).json({ error: "Something went wrong on our side. Please try again." });
  });

  return app;
}

/** Save a question and its answer, and record which documents it quoted so deletion can purge it. */
function saveTurn(db: DB, userId: number, question: string, answer: Answer, documentId: number | undefined): number {
  return db.transaction(() => {
    const id = Number(
      db.prepare("INSERT INTO chat_turns (user_id, question, answer_json, document_id) VALUES (?, ?, ?, ?)")
        .run(userId, question, JSON.stringify(answer), documentId ?? null).lastInsertRowid,
    );
    const link = db.prepare("INSERT OR IGNORE INTO chat_turn_docs (turn_id, user_id, document_id) VALUES (?, ?, ?)");
    for (const c of answer.citations) link.run(id, userId, c.documentId);
    // keep history bounded per user
    db.prepare("DELETE FROM chat_turns WHERE user_id = ? AND id NOT IN (SELECT id FROM chat_turns WHERE user_id = ? ORDER BY id DESC LIMIT 500)").run(userId, userId);
    return id;
  })();
}
