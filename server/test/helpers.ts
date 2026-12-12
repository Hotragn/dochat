import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { createApp } from "../src/app.js";
import { loadConfig, type Config } from "../src/config.js";
import { openDb } from "../src/db.js";
import type { Embedder } from "../src/embeddings.js";
import type { Generator } from "../src/answer.js";

const STOP = new Set("a an the is are was were of to in on for and or what who how when where why which does do did with by at from as that this it be can long".split(" "));

/** Deterministic offline embedder: hashed bag-of-words, L2-normalised. Same interface as the real one. */
export const hashEmbedder: Embedder = {
  async embed(texts) {
    return texts.map((t) => {
      const v = new Float32Array(384);
      for (const w of t.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
        if (STOP.has(w)) continue;
        let h = 2166136261;
        for (const ch of w.replace(/s$/, "")) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
        v[(h >>> 0) % 384] += 1;
      }
      const n = Math.hypot(...v) || 1;
      return v.map((x) => x / n);
    });
  },
};

export function makeCtx(over: { embedder?: Embedder; generate?: Generator | null; env?: NodeJS.ProcessEnv } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cwd-test-"));
  const cfg: Config = loadConfig({ DATA_DIR: dir, JWT_SECRET: "test-secret", SIMILARITY_THRESHOLD: "0.25", ...over.env });
  fs.mkdirSync(cfg.uploadDir, { recursive: true });
  const db = openDb(cfg.dbPath);
  const embedder = over.embedder ?? hashEmbedder;
  const app = createApp({ cfg, db, embedder, generate: over.generate === undefined ? null : over.generate });
  return { cfg, db, app, dir, cleanup: () => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

export type Ctx = ReturnType<typeof makeCtx>;

export async function signup(ctx: Ctx, email: string, password = "correct-horse-1") {
  const agent = request.agent(ctx.app);
  const res = await agent.post("/api/auth/signup").send({ email, password });
  if (res.status !== 201) throw new Error(`signup failed: ${res.status} ${JSON.stringify(res.body)}`);
  return agent;
}

export const upload = (agent: request.Agent, name: string, pdf: Buffer) =>
  agent.post("/api/documents").attach("file", pdf, { filename: name, contentType: "application/pdf" });

export const ask = (agent: request.Agent, question: string) => agent.post("/api/chat").send({ question });
