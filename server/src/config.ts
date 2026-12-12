import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export interface RateRule {
  limit: number; // requests allowed per window (0 disables the rule)
  windowMs: number;
}

export interface Config {
  apiPort: number;
  dataDir: string;
  uploadDir: string;
  dbPath: string;
  modelCacheDir: string;
  jwtSecret: string;
  production: boolean;
  trustProxy: boolean | number | string;
  similarityThreshold: number;
  topK: number;
  maxUploadBytes: number;
  maxPages: number;
  /** Optional local open-source model served by Ollama. Both must be set to enable it. */
  ollamaHost?: string;
  ollamaModel?: string;
  ollamaTimeoutMs: number;
  rate: { auth: RateRule; upload: RateRule; chat: RateRule };
}

function num(v: string | undefined, d: number): number {
  const n = v === undefined || v === "" ? NaN : Number(v);
  return Number.isFinite(n) ? n : d;
}

/** Express "trust proxy" value. Default "loopback": the Next.js server on the same host proxies /api. */
function trust(v: string | undefined): boolean | number | string {
  if (v === undefined || v === "") return "loopback";
  if (v === "true") return true;
  if (v === "false") return false;
  if (/^\d+$/.test(v)) return Number(v);
  return v; // e.g. "loopback, 10.0.0.0/8"
}

/** Load .env from the repo root (or cwd) without adding a dependency. Real env vars win. */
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
  const min = 60_000;
  return {
    apiPort: num(env.API_PORT, 4000),
    dataDir,
    uploadDir: path.join(dataDir, "uploads"),
    dbPath: path.join(dataDir, "app.db"),
    modelCacheDir: path.resolve(env.MODEL_CACHE_DIR || path.join(dataDir, "models")),
    jwtSecret,
    production: env.NODE_ENV === "production",
    trustProxy: trust(env.TRUST_PROXY),
    similarityThreshold: num(env.SIMILARITY_THRESHOLD, 0.35),
    topK: num(env.TOP_K, 5),
    maxUploadBytes: num(env.MAX_UPLOAD_MB, 25) * 1024 * 1024,
    maxPages: num(env.MAX_PAGES, 500),
    ollamaHost: env.OLLAMA_HOST ? env.OLLAMA_HOST.replace(/\/+$/, "") : undefined,
    ollamaModel: env.OLLAMA_MODEL || undefined,
    ollamaTimeoutMs: num(env.OLLAMA_TIMEOUT_MS, 20_000),
    rate: {
      auth: { limit: num(env.RATE_LIMIT_AUTH, 20), windowMs: 15 * min }, // per IP
      upload: { limit: num(env.RATE_LIMIT_UPLOAD, 30), windowMs: 60 * min }, // per user
      chat: { limit: num(env.RATE_LIMIT_CHAT, 30), windowMs: min }, // per user
    },
  };
}

/** Answer mode the server will actually use. Reported by /api/health and the startup log. */
export const answerMode = (cfg: Config): "ollama" | "extractive" => (cfg.ollamaHost && cfg.ollamaModel ? "ollama" : "extractive");
