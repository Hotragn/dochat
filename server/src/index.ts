import fs from "node:fs";
import { loadConfig, loadDotEnv } from "./config.js";
import { openDb } from "./db.js";
import { TransformersEmbedder } from "./embeddings.js";
import { createApp } from "./app.js";
import path from "node:path";

loadDotEnv();
const cfg = loadConfig();
fs.mkdirSync(cfg.uploadDir, { recursive: true });
const db = openDb(cfg.dbPath);
const embedder = new TransformersEmbedder(path.join(cfg.dataDir, "models"));
const app = createApp({ cfg, db, embedder });

app.listen(cfg.port, () => {
  const mode = cfg.anthropicKey ? "Anthropic" : cfg.openaiKey ? "OpenAI" : "extractive (no API key)";
  console.log(`API listening on http://localhost:${cfg.port}  | answers: ${mode}`);
  // Warm the model so the first upload/question isn't slow (downloads ~25MB on first run).
  embedder.embed(["warm up"]).then(
    () => console.log("Embedding model ready."),
    (e) => console.error("Embedding model failed to load (needs network on first run):", e?.message ?? e),
  );
});
