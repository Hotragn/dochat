/**
 * Retrieval and grounding evaluation on the bundled samples with the real local embedding model.
 * The question set below was written before the first run and is not tuned to the results.
 * Run: npm run eval -w server
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadConfig } from "../src/config.js";
import { openDb } from "../src/db.js";
import { TransformersEmbedder } from "../src/embeddings.js";
import { ingestDocument } from "../src/documents.js";
import { retrieve, type Hit } from "../src/retrieval.js";
import { buildAnswer, isRelevant } from "../src/answer.js";
import { findSamplesDir, listSamples } from "../src/samples.js";

const P = "travel-expense-policy.pdf", C = "service-agreement.pdf", M = "espresso-machine-manual.md";
const ANSWERABLE: [question: string, doc: string, expect: string][] = [
  ["What is the hotel cap per night in London?", P, "270"],
  ["What expenses are not reimbursable?", P, "Alcohol"],
  ["How long do I have to submit an expense claim?", P, "30 days"],
  ["Who approves an expense of 3,000 dollars?", P, "Department head"],
  ["What is the mileage rate for personal car use?", P, "0.67"],
  ["Can I fly business class?", P, "Business class"],
  ["What is the monthly retainer?", C, "8,500"],
  ["When is the last day to give notice of non-renewal?", C, "2 November 2028"],
  ["What happens if an invoice is paid late?", C, "1.5%"],
  ["How much notice is needed to terminate for convenience?", C, "60 days"],
  ["What is the liability cap for breach of confidentiality?", C, "250,000"],
  ["Who signed for Kestrel Foods?", C, "Daniel Reyes"],
  ["What does error code E03 mean?", M, "Pump blocked"],
  ["How often should I descale the machine?", M, "every 2 months"],
  ["Does the warranty cover damage from vinegar?", M, "vinegar"],
  ["How many grams of coffee for a double shot?", M, "18 grams"],
  ["What temperature should milk be steamed to?", M, "60 to 65"],
  ["What is not covered by the espresso machine warranty?", M, "does not cover"],
];
const UNANSWERABLE = [
  "What is the capital of Australia?",
  "How many vacation days do employees get?",
  "What is the CEO's salary?",
  "What is the parental leave policy?",
  "Who won the 2022 World Cup?",
  "What is the dress code for the office?",
  "How do I reset my password in the finance system?",
  "What is the interest rate on the company pension?",
  "What is the boiling point of mercury?",
  "How many employees does Kestrel Foods have?",
];

// Held-out set: written after the first run (which moved the default threshold from 0.3 to 0.35) and
// before any run against it. Reported separately so the tuning set does not flatter the numbers.
const HELD_OUT: [string, string, string][] = [
  ["What is the meal allowance in Singapore?", P, "75"],
  ["Do I need approval to book a trip 5 days before departure?", P, "7 days"],
  ["Is alcohol reimbursable?", P, "Alcohol"],
  ["How much is rush work billed at?", C, "180"],
  ["When does the initial term of the agreement end?", C, "31 January 2029"],
  ["Which law governs the agreement?", C, "England and Wales"],
  ["How long does the descaling cycle take?", M, "25 minutes"],
  ["What should I do if the machine shows E02?", M, "Unplug for 30 minutes"],
  ["How much water does the tank hold?", M, "1.8 litres"],
  ["When will the packaging redesign launch?", C, "1 September 2027"],
];
const HELD_OUT_UNANSWERABLE = [
  "What is the company's remote work policy?",
  "How much does the Aurora S2 cost?",
  "Who is the CFO of Northwind Analytics?",
  "What is the Agency's bank account number?",
  "Can I bring my dog to the office?",
  "What is the population of Manchester?",
];

const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), "docchat-eval-"));
const cfg = loadConfig({ ...process.env, DATA_DIR: dir, JWT_SECRET: "eval", OLLAMA_HOST: "", OLLAMA_MODEL: "" });
const db = openDb(cfg.dbPath);
const embedder = new TransformersEmbedder(process.env.MODEL_CACHE_DIR || path.resolve("data/models"));
db.prepare("INSERT INTO users (email, password_hash) VALUES ('eval@example.com', 'x')").run();
const samplesDir = findSamplesDir()!;
for (const s of listSamples(samplesDir)) await ingestDocument(db, cfg, embedder, 1, s.name, fs.readFileSync(path.join(samplesDir, s.file)));

const K = cfg.topK;
const has = (hits: Hit[], doc: string, expect: string) => hits.some((h) => h.documentName === doc && h.text.includes(expect));
const pct = (a: number, b: number) => `${a}/${b} (${Math.round((100 * a) / b)}%)`;

const allRanked: { hits: Hit[]; answerable: boolean }[] = [];
async function evaluate(label: string, answerable: [string, string, string][], unanswerable: string[]) {
  let hybridRecall = 0, denseRecall = 0, answered = 0, citedRight = 0, wrongDocTop = 0, cautionedAns = 0, cautionedUn = 0;
  const misses: string[] = [];
    for (const [q, doc, expect] of answerable) {
    const hits = await retrieve(db, embedder, 1, q, { topK: 1000 });
    allRanked.push({ hits, answerable: true });
    const hybrid = hits.slice(0, K);
    const dense = [...hits].sort((a, b) => b.score - a.score).slice(0, K);
    if (has(hybrid, doc, expect)) hybridRecall++;
    if (has(dense, doc, expect)) denseRecall++;
    const a = await buildAnswer(q, hybrid, cfg, null);
    if (a.found) answered++;
    if (a.found && /may not answer/.test(a.note ?? "")) cautionedAns++;
    const ok = a.found && a.citations.some((c) => c.document === doc && c.passage.includes(expect));
    if (ok) citedRight++;
    else misses.push(`  MISS  ${q}  -> ${a.found ? a.citations.map((c) => `${c.document}@${c.location}`).join(", ") : "refused"} (top score ${hits[0]?.score})`);
    if (a.found && a.citations[0]?.document !== doc) wrongDocTop++;
  }
  let refused = 0;
  const leaks: string[] = [];
  for (const q of unanswerable) {
    const hits = await retrieve(db, embedder, 1, q, { topK: 1000 });
    allRanked.push({ hits, answerable: false });
    const a = await buildAnswer(q, hits.slice(0, K), cfg, null);
    if (!a.found) refused++;
    else {
      const flagged = /may not answer/.test(a.note ?? "");
      if (flagged) cautionedUn++;
      leaks.push(`  ANSWERED${flagged ? " (flagged may-not-answer)" : ""}  ${q}  -> ${a.citations[0]?.document}@${a.citations[0]?.location} score ${a.citations[0]?.score}: ${a.answer.slice(0, 90).replace(/\n/g, " ")}`);
    }
  }

  console.log(`\n[${label}] DocChat retrieval/grounding eval  (embeddings: all-MiniLM-L6-v2, threshold ${cfg.similarityThreshold}, top-k ${K})`);
  console.log(`Answerable questions: ${answerable.length}, unanswerable: ${unanswerable.length}`);
  console.log(`Recall@${K} (expected passage retrieved)   hybrid ${pct(hybridRecall, answerable.length)}   dense only ${pct(denseRecall, answerable.length)}`);
  console.log(`Answered (not refused)                      ${pct(answered, answerable.length)}`);
  console.log(`Citation accuracy (answer cites expected passage) ${pct(citedRight, answerable.length)}`);
  console.log(`Answered with a different document first    ${wrongDocTop}`);
  console.log(`Correct refusals on unanswerable            ${pct(refused, unanswerable.length)}`);
  console.log(`Answered but flagged "may not answer"       answerable ${cautionedAns}, unanswerable ${cautionedUn}`);
  if (misses.length) console.log("\n" + misses.join("\n"));
  if (leaks.length) console.log("\n" + leaks.join("\n"));


}
await evaluate("tuning set", ANSWERABLE, UNANSWERABLE);
const tuningRanked = allRanked.splice(0);
await evaluate("held-out set", HELD_OUT, HELD_OUT_UNANSWERABLE);
allRanked.splice(0, allRanked.length, ...tuningRanked);

console.log("\nThreshold sweep on the tuning set (same retrieval, gate only):  threshold | answerable answered | unanswerable refused");
for (const t of [0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5]) {
  const c = { ...cfg, similarityThreshold: t };
  const ans = allRanked.filter((r) => r.answerable && r.hits.slice(0, K).some((h) => isRelevant(h, c))).length;
  const ref = allRanked.filter((r) => !r.answerable && !r.hits.slice(0, K).some((h) => isRelevant(h, c))).length;
  console.log(`  ${t.toFixed(2)}  |  ${pct(ans, ANSWERABLE.length)}  |  ${pct(ref, UNANSWERABLE.length)}`);
}
db.close();
fs.rmSync(dir, { recursive: true, force: true });
