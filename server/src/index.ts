import fs from "node:fs";
import { answerMode, loadConfig, loadDotEnv } from "./config.js";
import { openDb } from "./db.js";
import { TransformersEmbedder } from "./embeddings.js";
import { createApp } from "./app.js";

loadDotEnv();
const cfg = loadConfig();
fs.mkdirSync(cfg.uploadDir, { recursive: true });
const db = openDb(cfg.dbPath);
const embedder = new TransformersEmbedder(cfg.modelCacheDir);
const app = createApp({ cfg, db, embedder });
const log = (event: string, fields: Record<string, unknown> = {}) => console.log(JSON.stringify({ time: new Date().toISOString(), event, ...fields }));

const server = app.listen(cfg.apiPort, () => {
  log("startup", {
    apiPort: cfg.apiPort,
    answers: answerMode(cfg),
    ...(answerMode(cfg) === "ollama" ? { ollamaHost: cfg.ollamaHost, ollamaModel: cfg.ollamaModel, ollamaTimeoutMs: cfg.ollamaTimeoutMs } : {}),
    embeddings: "Xenova/all-MiniLM-L6-v2",
    similarityThreshold: cfg.similarityThreshold,
    topK: cfg.topK,
    maxUploadMb: cfg.maxUploadBytes / 1048576,
    maxPages: cfg.maxPages,
    trustProxy: cfg.trustProxy,
    dataDir: cfg.dataDir,
    production: cfg.production,
  });
  // Warm the model so the first upload/question isn't slow (downloads ~23 MB on first run).
  const t = Date.now();
  embedder.embed(["warm up"]).then(
    () => log("embeddings_ready", { ms: Date.now() - t }),
    (e) => log("embeddings_failed", { error: String(e?.message ?? e), hint: "the model downloads from huggingface.co on first run" }),
  );
});
// Bound how long a client may take to send a request; handlers have their own limits (Ollama timeout).
server.headersTimeout = 30_000;
server.requestTimeout = 5 * 60_000; // large uploads on slow links
server.keepAliveTimeout = 65_000;

let stopping = false;
function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  log("shutdown", { signal });
  server.close(() => {
    db.close();
    log("stopped");
    process.exit(0);
  });
  server.closeIdleConnections?.();
  setTimeout(() => {
    log("forced_exit", { reason: "requests still running after 15s" });
    process.exit(1);
  }, 15_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
