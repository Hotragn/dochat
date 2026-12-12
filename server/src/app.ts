import express, { type NextFunction, type Request, type Response } from "express";
import cookieParser from "cookie-parser";
import multer from "multer";
import type { Config } from "./config.js";
import type { DB } from "./db.js";
import type { Embedder } from "./embeddings.js";
import { checkPassword, clearSession, hashPassword, requireAuth, setSession } from "./auth.js";
import { deleteDocument, IngestError, ingestPdf, listDocuments } from "./documents.js";
import { retrieve } from "./retrieval.js";
import { buildAnswer, llmGenerate, type Generator } from "./answer.js";

export interface Deps {
  cfg: Config;
  db: DB;
  embedder: Embedder;
  generate?: Generator | null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function createApp({ cfg, db, embedder, generate = llmGenerate }: Deps) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());
  const auth = requireAuth(cfg);
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: cfg.maxUploadBytes, files: 1 } });

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, llm: cfg.anthropicKey ? "anthropic" : cfg.openaiKey ? "openai" : "extractive" });
  });

  // ---- auth ----
  const credentials = (req: Request) => {
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const password = String(req.body?.password ?? "");
    return { email, password };
  };

  app.post("/api/auth/signup", async (req, res, next) => {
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

  app.post("/api/auth/login", async (req, res, next) => {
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

  app.post("/api/documents", auth, upload.single("file"), async (req, res, next) => {
    try {
      if (!req.file) return void res.status(400).json({ error: "Attach a PDF in the 'file' field." });
      // Strip any path component a client might send; the name is only a label, never a filesystem path.
      const name = (req.file.originalname.split(/[\\/]/).pop() ?? "").normalize("NFC").trim().slice(0, 200);
      if (!name) return void res.status(400).json({ error: "File needs a name." });
      const { document, replaced } = await ingestPdf(db, cfg, embedder, req.userId!, name, req.file.buffer);
      res.status(replaced ? 200 : 201).json({ document, replaced });
    } catch (e) { next(e); }
  });

  app.delete("/api/documents/:id", auth, (req, res) => {
    const id = Number(req.params.id);
    // 404 (not 403) for other users' documents, so ids can't be probed.
    if (!Number.isInteger(id) || !deleteDocument(db, req.userId!, id)) return void res.status(404).json({ error: "Document not found." });
    res.json({ ok: true });
  });

  // ---- chat ----
  app.post("/api/chat", auth, async (req, res, next) => {
    try {
      const question = String(req.body?.question ?? "").trim();
      if (!question) return void res.status(400).json({ error: "Ask a question." });
      if (question.length > 2000) return void res.status(400).json({ error: "Question is too long (max 2000 characters)." });
      const hits = await retrieve(db, embedder, req.userId!, question, cfg.topK);
      res.json(await buildAnswer(question, hits, cfg, generate));
    } catch (e) { next(e); }
  });

  app.use("/api", (_req, res) => void res.status(404).json({ error: "Not found." }));

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof IngestError) return void res.status(err.status).json({ error: err.message });
    if (err instanceof multer.MulterError)
      return void res.status(err.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ error: err.code === "LIMIT_FILE_SIZE" ? "File is too large." : err.message });
    if (err?.type === "entity.parse.failed") return void res.status(400).json({ error: "Invalid JSON." });
    console.error(err);
    res.status(500).json({ error: "Something went wrong." });
  });

  return app;
}
