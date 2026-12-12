/**
 * Capacity benchmark with the real local embedding model, in-process (no HTTP):
 *  1. embedding throughput by batch size
 *  2. ingest time for a generated 100-page PDF with tables, headers and footers
 *  3. question latency (retrieval + extractive answer) once one user has ~3,000 chunks
 *  4. process memory at each stage
 * Run: npm run bench -w server   (BENCH_DOCS=15 by default, BENCH_BATCH=1 to compare batch sizes)
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadConfig } from "../src/config.js";
import { openDb } from "../src/db.js";
import { TransformersEmbedder } from "../src/embeddings.js";
import { ingestDocument } from "../src/documents.js";
import { retrieve } from "../src/retrieval.js";
import { buildAnswer } from "../src/answer.js";
import { writePdf, type Block } from "./pdfwriter.js";

const mb = () => {
  const m = process.memoryUsage();
  return `rss ${Math.round(m.rss / 1048576)} MB, heap ${Math.round(m.heapUsed / 1048576)} MB`;
};
const ms = (t: number) => Math.round(performance.now() - t);
let seed = 7;
const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed % n);
const pick = <T>(a: T[]) => a[rnd(a.length)];

const TOPICS = ["procurement", "data retention", "incident response", "vendor onboarding", "travel", "payroll", "access control", "backup", "customer refunds", "equipment loans", "training", "health and safety", "remote work", "overtime", "contract renewals"];
const VERBS = ["must be approved by", "is reviewed every quarter by", "is the responsibility of", "is recorded by", "must be reported to"];
const ROLES = ["the finance team", "the security officer", "a department head", "the operations manager", "the legal team", "the site supervisor"];

function bigDoc(docNo: number, pages: number): Buffer {
  const blocks: Block[] = [];
  for (let p = 1; p <= pages; p++) {
    const topic = pick(TOPICS);
    blocks.push({ h: `${docNo}.${p} ${topic[0].toUpperCase()}${topic.slice(1)} rules for region ${p}` });
    for (let k = 0; k < 3; k++)
      blocks.push({ p: `For region ${p}, ${topic} ${pick(VERBS)} ${pick(ROLES)} within ${5 + rnd(55)} days. Requests above ${100 * (1 + rnd(90))} USD need a second signature, and records are kept for ${1 + rnd(9)} years. Item code R${docNo}-${p}-${k} applies to every ${topic} case opened after ${1 + rnd(28)} March 202${rnd(9)}.` });
    blocks.push({ table: [["Item", "Limit (USD)", "Owner", "Review"], ...Array.from({ length: 6 }, (_, r) => [`R${docNo}-${p}-T${r}`, String(50 * (1 + rnd(200))), pick(ROLES), `${1 + rnd(12)} months`])], cols: [0, 110, 220, 380] });
    blocks.push({ p: `Exceptions for ${topic} in region ${p} are not allowed unless ${pick(ROLES)} agrees in writing before the work starts.` });
    blocks.push({ gap: 400 }); // push the next section to a new page
  }
  return writePdf({ header: `Benchmark Handbook ${docNo} | Internal`, footer: (n, t) => `Page ${n} of ${t}`, blocks });
}

const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), "docchat-bench-"));
const cfg = loadConfig({ ...process.env, DATA_DIR: dir, JWT_SECRET: "bench", OLLAMA_HOST: "", OLLAMA_MODEL: "" });
const db = openDb(cfg.dbPath);
const cache = process.env.MODEL_CACHE_DIR || path.resolve("data/models");
console.log(`node ${process.version}, ${os.cpus().length} x ${os.cpus()[0]?.model}, start: ${mb()}`);

// 1. batch size (separate model instances, so this inflates memory; off unless BENCH_BATCH=1)
const sample = Array.from({ length: 128 }, (_, i) => `Sample chunk ${i}: ${pick(TOPICS)} ${pick(VERBS)} ${pick(ROLES)}. `.repeat(8));
for (const bs of process.env.BENCH_BATCH ? [8, 16, 32, 64] : []) {
  const e = new TransformersEmbedder(cache, bs);
  await e.embed(["warm"]);
  const t = performance.now();
  await e.embed(sample);
  console.log(`embed 128 chunks (~${sample[0].length} chars) batch ${bs}: ${ms(t)} ms`);
}

const embedder = new TransformersEmbedder(cache);
await embedder.embed(["warm"]);
console.log(`model loaded: ${mb()}`);
db.prepare("INSERT INTO users (email, password_hash) VALUES ('bench@example.com', 'x')").run();

// 2. one 100-page PDF, timed
const pdf = bigDoc(1, 100);
let t = performance.now();
const r = await ingestDocument(db, cfg, embedder, 1, "handbook-1.pdf", pdf);
console.log(`ingest 100-page PDF (${Math.round(pdf.length / 1024)} KB): ${r.document.page_count} pages, ${r.document.chunk_count} chunks in ${ms(t)} ms; ${mb()}`);

// 3. grow the library to ~3,000 chunks
const docs = Number(process.env.BENCH_DOCS || 15);
t = performance.now();
for (let d = 2; d <= docs; d++) await ingestDocument(db, cfg, embedder, 1, `handbook-${d}.pdf`, bigDoc(d, 100));
const chunks = (db.prepare("SELECT COUNT(*) n FROM chunks WHERE user_id = 1").get() as { n: number }).n;
console.log(`library: ${docs} documents, ${chunks} chunks (further ${docs - 1} ingests took ${ms(t)} ms); ${mb()}`);

const questions = [
  ...Array.from({ length: 10 }, (_, i) => `Who approves ${TOPICS[i]} in region ${10 + i}?`),
  ...Array.from({ length: 10 }, (_, i) => `What is the limit for item R${1 + (i % docs)}-${20 + i}-T${i % 6}?`),
  ...Array.from({ length: 10 }, (_, i) => `How long are ${TOPICS[(i + 3) % TOPICS.length]} records kept?`),
];
const lat: number[] = [];
let found = 0;
for (const q of questions) {
  const s = performance.now();
  const hits = await retrieve(db, embedder, 1, q, { topK: cfg.topK });
  const a = await buildAnswer(q, hits, cfg, null);
  lat.push(performance.now() - s);
  if (a.found) found++;
}
lat.sort((a, b) => a - b);
const q = (p: number) => Math.round(lat[Math.min(lat.length - 1, Math.floor(p * lat.length))]);
console.log(`questions over ${chunks} chunks: n=${lat.length}, p50 ${q(0.5)} ms, p95 ${q(0.95)} ms, max ${Math.round(lat[lat.length - 1])} ms, answered ${found}/${lat.length}; ${mb()}`);
const dbSize = fs.statSync(cfg.dbPath).size + (fs.existsSync(cfg.dbPath + "-wal") ? fs.statSync(cfg.dbPath + "-wal").size : 0);
console.log(`sqlite size: ${Math.round(dbSize / 1048576)} MB (${Math.round(dbSize / chunks)} bytes per chunk incl. 1,536-byte vector)`);
db.close();
fs.rmSync(dir, { recursive: true, force: true });
