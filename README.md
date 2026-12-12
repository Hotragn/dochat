<p align="center">
  <img src="docs/logo.svg" width="84" height="84" alt="DocChat logo">
</p>

<h1 align="center">DocChat</h1>

<p align="center">
  <strong>Chat with your documents. Every answer shows where it came from.</strong><br>
  Upload your PDFs, ask in plain language, and get answers quoted from the exact page,<br>
  or an honest refusal when your documents do not contain the answer.
</p>

<p align="center">
  <a href="https://docchat-kpm3.onrender.com"><img src="https://img.shields.io/badge/Live%20demo-docchat--kpm3.onrender.com-1f5f56?style=for-the-badge" alt="Live demo"></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/Next.js-000000?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js">
  <img src="https://img.shields.io/badge/Express-000000?style=flat-square&logo=express&logoColor=white" alt="Express">
  <img src="https://img.shields.io/badge/Tailwind%20CSS-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS">
  <img src="https://img.shields.io/badge/SQLite-003B57?style=flat-square&logo=sqlite&logoColor=white" alt="SQLite">
  <img src="https://img.shields.io/badge/RAG-from%20scratch-1f5f56?style=flat-square" alt="RAG from scratch">
  <img src="https://img.shields.io/badge/Open--source%20models-no%20API%20key-f6e7a8?style=flat-square" alt="Open-source models, no API key">
  <img src="https://img.shields.io/badge/Tests-57%20passing-2ea44f?style=flat-square" alt="57 tests passing">
</p>

<p align="center">
  <a href="https://docchat-kpm3.onrender.com">Live Demo</a> ·
  <a href="#acceptance-test">Acceptance Test</a> ·
  <a href="#setup-and-deployment">Setup and Deployment</a> ·
  <a href="#system-architecture">System Architecture</a> ·
  <a href="#evaluation-and-performance">Evaluation and Performance</a> ·
  <a href="docs/AI-SETUP.md">AI Setup</a> ·
  <a href="docs/REFERENCES.md">References</a>
</p>

![DocChat answering a question from a table, with the cited passage open](docs/screenshot.png)

## Overview

DocChat lets you upload your own documents and ask them questions in plain language. Every answer shows the document name, version, page and exact passage it came from. If your documents don't contain the answer, DocChat says so instead of guessing.

I built it for people who make real decisions from long documents they didn't write: contracts, policies, manuals and reports, often PDFs full of tables. They need answers they can check, privacy, and confidence that an answer never comes from a version they have already replaced.

**Live:** [docchat-kpm3.onrender.com](https://docchat-kpm3.onrender.com). Sign up with any email, add a sample document, and ask something. The free host sleeps when idle, so the first visit can take about a minute, and its data resets when it restarts or redeploys.

It also runs on one machine with one command, with no API keys or paid services, and no document text leaves that machine.

## Features

- **Cited answers.** Each answer is quoted from your documents. Open a citation to see the full passage highlighted, with document, version and page.
- **Honest refusal.** If nothing in your documents is close enough, DocChat refuses instead of guessing.
- **Private by account.** Retrieval only searches your own documents. Another user's document is invisible, not just locked.
- **Versions that replace.** Uploading a file with the same name replaces the old one atomically, so answers never come from a stale copy.
- **Deletion that deletes.** Removing a document removes its text, vectors, stored file, and every saved answer that quoted it.
- **Tables survive.** PDF parsing keeps table rows together, so a rate, fee or date in a table can be found and cited by page.
- **Document discovery.** Each document gets an overview and suggested starter questions.
- **Awkward files handled plainly.** Corrupt, encrypted, scanned, empty and misnamed files get a clear message, not a crash.
- **Open-source models only.** Local `all-MiniLM-L6-v2` embeddings, extractive answers by default, and an optional local Ollama model whose draft is discarded unless every sentence cites its source.

![How a document becomes a cited answer](docs/architecture.svg)

**Stack:** TypeScript throughout. Next.js and Tailwind CSS (`web/`), Express (`server/`), SQLite, and local open-source embeddings. The RAG pipeline (chunking, hybrid retrieval, refusal, citations) is written from scratch with no framework.

## Acceptance Test

1. Open the [live demo](https://docchat-kpm3.onrender.com), or [run it locally](#setup-and-deployment) and open <http://localhost:3000>.
2. Create an account with any email and a password of 8 or more characters.
3. With an empty library, click a sample to add it. The three fictional samples in `samples/` are a travel and expense policy (PDF with rate tables), a services contract (PDF with fees and dates), and an espresso machine manual (Markdown with an error-code table).
4. Ask these and open the citation under each answer:
   - "What is the hotel cap per night in London?" (a table row, page 1 of the policy)
   - "What is the monthly retainer?" (the contract's fee table)
   - "What does error code E03 mean?" (the manual's error table)
5. Ask "What is the capital of Australia?". You get "I could not find that in your documents." with no citation.
6. Upload [`samples/updated/travel-expense-policy.pdf`](samples/updated/travel-expense-policy.pdf). Same name, so it replaces the policy and the badge shows v2. Ask the London question again: 285, not 270.
7. Delete a document and ask about it again. You get a refusal, and saved answers that quoted it are gone from history.
8. Optional: sign up as a second user in a private window. You see none of the first user's documents, and questions about them are refused.

## Setup and Deployment

Node 20 or newer (developed on Node 24).

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. The web app on port 3000 proxies `/api/*` to Express on port 4000.

On first start the server downloads the embedding model (about 23 MB) into `server/data/models/`, then runs offline. It logs `embeddings_ready` when the model is loaded; a question asked before then gets a plain "not available yet" message. Everything DocChat stores (SQLite file, uploads, model cache, generated JWT secret) lives in `server/data/`. Delete that folder to start fresh.

**Docker:** `docker compose up --build`, then open <http://localhost:3000>. Data lives in the `docchat-data` volume. Set `JWT_SECRET` in your shell or a `.env` file for a real deployment.

**Production:**

```bash
npm run build
JWT_SECRET=<a long random value> NODE_ENV=production npm start
```

With `NODE_ENV=production` the session cookie is `Secure`, so serve it over HTTPS. `render.yaml` is the Render blueprint behind the live demo: one Docker service on a free instance with no persistent disk. For a permanent deployment, use a paid instance with a disk mounted at `/data`.

### Environment Variables

Nothing needs to be set. [`.env.example`](.env.example) lists every variable the code reads, with its default. The ones you are most likely to touch:

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` / `API_PORT` | 3000 / 4000 | Web port and API port |
| `DATA_DIR` | `./data`, inside `server/` | SQLite file, uploads, model cache |
| `JWT_SECRET` | generated into `server/data/jwt-secret` | Signs the login cookie. Set it in production |
| `SIMILARITY_THRESHOLD` | 0.35 | Below this best score, DocChat refuses |
| `TOP_K` | 5 | Passages retrieved per question |
| `MAX_UPLOAD_MB` / `MAX_PAGES` | 25 / 500 | Upload limits (rebuild the web app after changing `MAX_UPLOAD_MB`) |
| `OLLAMA_HOST` / `OLLAMA_MODEL` | empty | Optional local model |
| `RATE_LIMIT_AUTH` / `_UPLOAD` / `_CHAT` | 20 / 30 / 30 | Sign-ins per IP per 15 min, uploads per user per hour, questions per user per minute |

### Additional Commands

| Command | What it does |
| --- | --- |
| `npm test` | 57 server tests, offline with a stub embedder |
| `npm run typecheck` | Type-checks server and web |
| `npm run smoke` | End-to-end check against a running server: sign-up, upload, cited answer, refusal, replace, second-user isolation, delete. Add `BASE=http://localhost:3000` to go through the web proxy |
| `npm run eval` | Retrieval, citation and refusal evaluation with the real model ([results](#evaluation-and-performance)) |
| `npm run bench` | Capacity benchmark on generated 100-page PDFs. Took 158 s on a 4-vCPU machine |

## System Architecture

**Sign-in.** Email and bcrypt-hashed password. The session is a JWT in an `httpOnly`, `SameSite=Lax` cookie. The browser only talks to the Next.js origin, which proxies `/api/*` to Express, so the cookie stays first-party and there is no CORS.

**Ingest.** A PDF is checked by its bytes, then parsed page by page with pdf.js. Text pieces are regrouped into lines by position; wide gaps stay as spaces so table columns remain readable, and large vertical gaps become paragraph breaks. Headers and footers repeated across pages are removed. Text and Markdown files are split by heading.

**Chunking.** Chunks never cross a page, so each one carries an exact page number (or, for text files, a section and line range). Pages are split on paragraph boundaries into chunks of about 900 characters with up to 150 characters of overlap. A run of table-like lines stays together and is only split between whole rows.

**Embeddings.** Each chunk becomes a 384-number vector from `all-MiniLM-L6-v2`, run locally through `@xenova/transformers` and stored as a blob next to the chunk in SQLite.

**Retrieval.** The question is embedded the same way. The asking user's chunks, and only theirs, are ranked by cosine similarity and by BM25 keyword score, merged with reciprocal rank fusion, and the top 5 kept. You can ask across all documents or one.

**Refusal.** If no chunk reaches similarity 0.35, the answer is "I could not find that in your documents." with no citations and no model call. A chunk containing nearly all of the question's distinctive words may pass slightly below the bar, because long lists dilute embeddings. If the question names a word found nowhere in your documents, the bar rises by 0.05 and any answer that still passes names the missing word in a warning.

**Answers.** By default the answer is extractive: sentences from the top chunks that share words with the question, each tagged with its source. Chunks scoring well below the best hit are dropped, and if the passages cover under half of the question's distinctive words, the answer warns that it may not answer the question. If `OLLAMA_HOST` and `OLLAMA_MODEL` are set, a local model writes the answer from only the retrieved chunks and must cite `[n]` after every sentence. The draft is kept only if every sentence cites a real source and every figure appears in the source it cites; otherwise you get the extractive answer with a note.

**Versioning.** A same-name upload is parsed and embedded first. Then one SQLite transaction deletes the old chunks, bumps the version and inserts the new ones. If anything fails, it rolls back and the old version stays. Re-uploading identical bytes changes nothing.

**Deletion.** Hard deletion: document row, chunks and vectors, stored file, and every saved answer that quoted it.

### Malformed and Unsupported Files

| File | What DocChat does |
| --- | --- |
| Corrupt PDF, or another file renamed to `.pdf` | Rejected with a plain message; the type is checked by bytes, not name |
| Password-protected PDF | Rejected, asking you to remove the password |
| Scanned PDF with no text layer | Rejected (no OCR yet). Partly scanned files are accepted with a warning naming the unsearchable pages |
| Empty or nearly empty file | Rejected as having nothing to search |
| Over 25 MB or 500 pages | Rejected with the limit in the message |
| Same name, same bytes / new bytes | No change / replaced as the next version |
| Binary data in `.txt` or `.md`; Word, HTML, images | Rejected. PDF, `.txt` and `.md` are supported |

## Evaluation and Performance

All numbers below come from `npm run eval` and `npm run bench`, run on 12 December 2026 on Node v24.22.1, 4 vCPUs (AMD EPYC 9D25), 7.8 GiB RAM, with the real embedding model and no Ollama. Rerun them yourself: with the model cached, eval took 6 s and bench 158 s.

### Answer Quality

`npm run eval` ingests the three samples and asks 44 questions with a known expected passage or no answer at all. The tuning set was written before the first run and used to pick the threshold. The held-out set was written after that and has not been tuned against.

| Metric | Tuning set | Held-out set |
| --- | --- | --- |
| Recall@5: expected passage in the top 5 (hybrid) | 18/18 (100%) | 10/10 (100%) |
| Recall@5, cosine only | 18/18 (100%) | 10/10 (100%) |
| Answered rate on answerable questions | 18/18 (100%) | 9/10 (90%) |
| Citation accuracy: answer cites the expected passage | 17/18 (94%) | 9/10 (90%) |
| Correct refusals on unanswerable questions | 9/10 (90%) | 3/6 (50%) |
| Unanswerable but answered with a "may not answer" warning | 0 of 1 | 2 of 3 |
| Answered from the wrong document first | 0 | 0 |

The misses:

- Tuning, cited wrong: "When is the last day to give notice of non-renewal?" quotes the 90-day notice rule but not the date it works out to.
- Tuning, wrongly answered: "How many employees does Kestrel Foods have?" quotes the contract's signature block, which names Kestrel Foods.
- Held-out, wrongly refused: "Is alcohol reimbursable?" scored 0.14, far below the bar, even though the policy lists alcohol among non-reimbursable expenses. Short questions built around one word seem to score low.
- Held-out, wrongly answered: "How much does the Aurora S2 cost?" quoted the warranty section with no warning. The remote work and CFO questions were answered with a warning.

### Threshold Selection

The sweep reruns the refusal gate on the tuning set at each threshold:

| Threshold | Answerable answered | Unanswerable refused |
| --- | --- | --- |
| 0.20 | 18/18 | 2/10 |
| 0.25 | 18/18 | 3/10 |
| 0.30 | 18/18 | 7/10 |
| **0.35** | **18/18** | **9/10** |
| 0.40 | 18/18 | 9/10 |
| 0.45 | 17/18 | 9/10 |
| 0.50 | 14/18 | 9/10 |

0.35 is the lowest value that reaches the best refusal rate without losing an answerable question. 0.40 scores the same on this set; I took the lower bar so fewer real answers get refused.

### Latency, Throughput, and Capacity

`npm run bench` runs in-process (no HTTP) with the real model on generated 100-page PDFs, each page with prose, a six-row table, and a running header and footer.

| Measurement | Result |
| --- | --- |
| Ingest one 100-page PDF (283 KB) | 200 chunks in 14.5 s: 6.9 pages/s, 13.8 chunks/s |
| Ingest 14 more 100-page PDFs | 136.5 s total, 9.7 s each: 10.3 pages/s, 20.5 chunks/s |
| Library for one user | 15 documents, 1,500 pages, 3,000 chunks |
| Question latency over 3,000 chunks (retrieval and extractive answer, n=30) | p50 120 ms, p95 271 ms, max 376 ms |
| Generated questions answered, not refused | 30/30 |
| Process memory (RSS) | 214 MB with the model loaded, 1.1 GB after ingesting |
| SQLite size | 16 MB, about 5.6 KB per chunk including the 1,536-byte vector |

**Capacity envelope.** Measured: one user with 1,500 pages (3,000 chunks) gets answers in about 120 ms median on 4 vCPUs. Not measured: anything larger. Search is a full scan of one user's chunks, so I expect latency to grow with library size. The upload request waits for parsing and embedding, so a 500-page PDF (the upload limit) should take about 50 to 75 seconds by extrapolation from the rates above. Everything runs in one server process, and I did not load-test concurrent users or questions asked during an ingest. The "30/30 answered" row only shows nothing was wrongly refused; those generated questions have no labelled answers.

### Evaluation Limitations

- 44 questions on three short fictional documents, written by me. That shows the pipeline behaves as designed; it is not a benchmark and does not prove it works on your documents.
- Held-out refusal is the weak number: 3 of 6. The threshold does not generalise as well as the tuning set suggests, and plausible but wrong answers are the main risk below.
- Recall is 100% on both sets, so this data cannot show whether hybrid retrieval beats cosine alone.
- "Cites the expected passage" means the cited chunk contains an expected phrase. Nobody has judged each answer for full support.
- Ollama mode is tested only against a mocked server. I have not measured a real local model's answer quality or latency.
- The benchmark documents are synthetic and repetitive, and timings are from one run on one machine.

## Design Decisions and Trade-Offs

**I chose SQLite with in-process vector search.** A reviewer can run the app without installing a database, and the schema is plain SQL that ports to Postgres. Search is a linear scan over one user's chunks: fine for thousands of chunks per user, not for millions. The next step is Postgres with pgvector.

**I chose local embeddings.** No key, and no document text leaves the machine. The cost: MiniLM is small and mostly English, weaker than hosted models, and the first start downloads it.

**I made extractive answers the default and a local model optional.** The app works with nothing installed, and a quote can't invent anything. The cost is that an excerpt is not a synthesis: questions that need passages combined or arithmetic get quoted evidence rather than a composed answer.

**I picked one global threshold.** 0.35 from the sweep above. It is one number for every kind of document, and it is configurable.

**I added BM25 next to embeddings.** Users ask about exact terms like error codes, names and amounts, which embeddings blur. On my eval both reach 100% recall, so the gain is not yet proven.

**I made same-name uploads replace.** An answer can never come from a stale version. The risk is overwriting a document someone meant to keep, with no undo yet.

**I made deletion hard.** Users expect deleted things to be gone, and soft-deleted copies would be a privacy liability.

**I used email and password with a JWT cookie.** It is the simplest auth a stranger can try without an identity provider. Another user's document id returns 404, not 403, so ids can't be probed. I used `bcryptjs` so `npm install` never needs a compiler.

## Scope Exclusions

- **OCR for scanned PDFs.** Heavy, and often wrong on tables. I reject scans with a clear message instead of indexing empty pages.
- **Word, HTML and other formats.** PDF, text and Markdown cover the brief.
- **Email verification, password reset, account deletion.** Needed before real users, not for a reviewable first version.
- **CSRF tokens.** `SameSite=Lax` and JSON or multipart-only endpoints cover the common cases, but there is no second layer.
- **Background ingestion.** An upload waits for parsing and embedding, so a large PDF means a long request. A job queue with progress would fix that.
- **Re-ranking and streaming answers.** Retrieval already finds the expected passage for every eval question. A cross-encoder is the next step if that changes on real documents.
- **Shared rate limits.** Limits live in memory, reset on restart, and aren't shared across instances.
- **Automated browser tests.** The UI is covered by type-checking, a production build, the smoke check through the web proxy, and manual walkthroughs at desktop and phone sizes.

## Limitations and Risks

1. **Plausible but wrong answers.** The risk I worry about most. Retrieval can return a passage that is on topic but doesn't answer the question, and a similarity score can't tell the difference. Held-out refusal was 3 of 6. Citations let the user check, but only if they do.
2. **Silent parsing loss.** Multi-column layouts, merged cells and odd fonts can scramble text, so the answer is in the PDF but not in the index, and the user can't see why. A preview of the extracted text would help.
3. **Too many or too few refusals.** One threshold decides which failure users see, and it will behave differently on other document types and languages.
4. **Sensitive data at rest.** Files and SQLite are not encrypted on disk, and there is no retention policy yet.
5. **Prompt injection through documents.** In Ollama mode, document text goes into the prompt. It is marked as data and every sentence must cite a source, which narrows the risk but doesn't remove it.
6. **Overwriting by accident.** A same-name upload replaces immediately, with no confirmation or undo.
7. **Scale.** Linear search and in-request embedding won't hold up with many users or large libraries.

## Testing and Verification

`npm test` runs 57 tests in 5 files, offline with a stub embedder, so no model download is needed.

| File | Tests | What it proves |
| --- | --- | --- |
| `server/test/rules.test.ts` | 12 | Isolation (another user can't list, read, delete or get answers from your documents; 404 not 403), versioning (replace, old chunks gone, failed replace rolls back), hard deletion, refusal below the threshold, auth |
| `server/test/features.test.ts` | 20 | Text and Markdown files, history purge on delete or replace, asking within one document, hybrid retrieval, questions about things the documents never mention, overviews |
| `server/test/hardening.test.ts` | 10 | Rate limits, security headers, upload validation, header and footer removal, model not yet loaded |
| `server/test/ollama.test.ts` | 10 | Local model path with a mocked server: uncited or unsupported drafts discarded, timeouts fall back |
| `server/test/chunker.test.ts` | 5 | Page numbers kept, paragraph overlap, table rows kept whole |

Beyond unit tests: `npm run smoke` drives the real HTTP API end to end, `npm run eval` measures answer quality, and `npm run bench` measures speed (see [Evaluation and Performance](#evaluation-and-performance)).

## AI-Assisted Development

I built DocChat with Claude Code. [CLAUDE.md](CLAUDE.md) holds the standing rules every session followed: the fixed stack, the architecture, and the grounding, privacy, versioning and deletion rules, each of which needed tests. I split the work into focused sessions (core backend, interface, hostile QA, documentation) and accepted no claim without a test or a fresh-clone run behind it.

**Where the AI was wrong.** The first version set the refusal threshold to 0.3. It looked reasonable and every test passed. When I had Claude build a labelled evaluation over the samples, it showed that at 0.3 three of ten unanswerable questions got confident-looking answers from loosely related passages. I raised it to 0.35 (commit `6f981c9`). Other corrections: it first wired answers to hosted proprietary APIs, which I replaced with open-source local models only; its extractive answers padded out with off-topic lines; and it tore down pdf.js without destroying the worker.

[docs/DocChat-Deliverables.pdf](docs/DocChat-Deliverables.pdf): the deliverables document, with requirements traceability and the evaluation and performance results
- [docs/AI-SETUP.md](docs/AI-SETUP.md) has the main prompts, every correction with where it was in the code and how I verified it, and the limits of my evaluation.

## References

[docs/REFERENCES.md](docs/REFERENCES.md) lists the papers and tools behind the design and whether I adopted, adapted or rejected each: RAG (Lewis et al., 2020), Sentence-BERT, BM25, reciprocal rank fusion, pdf.js, Transformers.js, Ollama, indirect prompt injection (Greshake et al., 2023), Ragas, pgvector, and the OWASP password storage and IDOR cheat sheets.

## Project Structure

```
server/src/      app.ts (routes) · auth.ts · documents.ts (ingest, replace, delete) · pdf.ts · textdoc.ts · text.ts
                 chunker.ts · embeddings.ts · retrieval.ts · answer.ts · outline.ts · samples.ts
                 ratelimit.ts · db.ts · config.ts · index.ts
server/test/     rules · features · hardening · ollama · chunker tests, plus helpers
server/scripts/  smoke.ts · eval.ts · bench.ts · make-samples.ts · pdfwriter.ts
web/             app/ (pages) · components/ · lib/api.ts
samples/         three fictional documents and an updated version of the policy
```
