import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export interface Config {
  port: number;
  dataDir: string;
  uploadDir: string;
  dbPath: string;
  jwtSecret: string;
  webOrigin: string;
  production: boolean;
  similarityThreshold: number;
  topK: number;
  maxUploadBytes: number;
  anthropicKey?: string;
  anthropicModel: string;
  openaiKey?: string;
  openaiModel: string;
}

function num(v: string | undefined, d: number): number {
  const n = v === undefined || v === "" ? NaN : Number(v);
  return Number.isFinite(n) ? n : d;
}

/** Load .env from the repo root (or cwd) without adding a dependency. */
export function loadDotEnv(): void {
  for (const p of [path.resolve(process.cwd(), ".env"), path.resolve(process.cwd(), "../.env")]) {
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const dataDir = path.resolve(env.DATA_DIR || "./data");
  fs.mkdirSync(dataDir, { recursive: true });
  let jwtSecret = env.JWT_SECRET;
  if (!jwtSecret) {
    const f = path.join(dataDir, "jwt-secret");
    if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(48).toString("hex"), { mode: 0o600 });
    jwtSecret = fs.readFileSync(f, "utf8").trim();
  }
  return {
    port: num(env.PORT, 4000),
    dataDir,
    uploadDir: path.join(dataDir, "uploads"),
    dbPath: path.join(dataDir, "app.db"),
    jwtSecret,
    webOrigin: env.WEB_ORIGIN || "http://localhost:3000",
    production: env.NODE_ENV === "production",
    similarityThreshold: num(env.SIMILARITY_THRESHOLD, 0.3),
    topK: num(env.TOP_K, 5),
    maxUploadBytes: num(env.MAX_UPLOAD_MB, 25) * 1024 * 1024,
    anthropicKey: env.ANTHROPIC_API_KEY || undefined,
    anthropicModel: env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
    openaiKey: env.OPENAI_API_KEY || undefined,
    openaiModel: env.OPENAI_MODEL || "gpt-4o-mini",
  };
}
