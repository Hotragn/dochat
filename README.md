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
  <a href="https://docchat-kpm3.onrender.com">Try it live</a> ·
  <a href="#test-it-in-two-minutes">Test it in two minutes</a> ·
  <a href="#run-it">Run it yourself</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="docs/AI-SETUP.md">AI setup</a> ·
  <a href="docs/REFERENCES.md">References</a>
</p>

![DocChat answering a question from a table, with the cited passage open](docs/screenshot.png)

## About

DocChat lets you upload your own documents and ask them questions in plain language. Every answer shows where it came from: the document name, the version, the page, and the exact passage. If your documents don't contain the answer, DocChat says so instead of guessing.

I built it for people who make real decisions from long documents they didn't write: contracts, policies, manuals and reports, often PDFs full of tables. Those people need three things: answers they can check, privacy, and confidence that an answer never comes from a version they have already replaced.

**Try it with no setup:** [docchat-kpm3.onrender.com](https://docchat-kpm3.onrender.com). Sign up with any email, add a sample document, and ask it something. The free host sleeps when idle, so the first visit can take about a minute to wake up.

It also runs on one machine with one command. It needs no API keys and no paid services, and no document text ever leaves the machine it runs on.

## Features

- **Cited answers.** Every answer is quoted from your documents and tagged with its source. Open the citation to see the full passage, highlighted, with the document name, version, and page.
- **Honest refusal.** If nothing in your documents is close enough, DocChat refuses instead of guessing. A wrong answer is worse than no answer.
- **Private by account.** Retrieval only ever searches your own documents. Another user's document is invisible, not just locked.
- **Versions that replace.** Upload a newer file under the same name and it replaces the old one atomically, so answers never come from a stale copy.
- **Deletion that deletes.** Removing a document removes its text, its vectors, the stored file, and every saved answer that quoted it.
- **Tables survive.** PDF parsing keeps table rows together, so a rate, fee, or date in a table can be found and cited by page.
- **Document discovery.** Each document gets an overview and suggested starter questions, for files you didn't write.
- **Awkward files handled plainly.** Corrupt, encrypted, scanned, empty, and misnamed files get a clear message, not a crash or a silent wrong answer.
- **Open-source models only.** Local embeddings with all-MiniLM-L6-v2, extractive answers by default, and an optional local Ollama model whose draft is discarded unless every sentence cites its source.

![How a document becomes a cited answer](docs/architecture.svg)

**Stack:** TypeScript throughout. Next.js and Tailwind CSS (`web/`), Express (`server/`), SQLite, and local open-source embeddings. The RAG pipeline (chunking, hybrid retrieval, refusal, citations) is built from scratch, with no framework.

More detail:
- [docs/AI-SETUP.md](docs/AI-SETUP.md): how I directed Claude Code, the prompts I used, and where I corrected it
- [docs/REFERENCES.md](docs/REFERENCES.md): the papers and tools behind the design, and what I took from each
- [CLAUDE.md](CLAUDE.md): the standing rules every AI session on this repo had to follow

## Test it in two minutes

1. Start it locally (see [Run it](#run-it)) and open <http://localhost:3000>.
2. Create an account with any email and a password of 8 or more characters.
3. With an empty library, click a sample to add it. There are three fictional ones in `samples/`: a travel and expense policy (PDF with rate tables), a services contract (PDF with fees and dates), and an espresso machine manual (Markdown with an error-code table).
4. Ask questions like these and open the citation under each answer:
   - "What is the hotel cap per night in London?" (answer from a table, cites page 1 of the policy)
   - "What is the monthly retainer?" (a row in the contract's fee table)
   - "What does error code E03 mean?" (a row in the manual's table)
5. Ask something the documents don't cover, such as "What is the capital of Australia?". You should get "I could not find that in your documents." with no citation.
6. Replace a version: upload `samples/updated/travel-expense-policy.pdf`. It has the same name, so it replaces the policy and the version badge goes to v2. Ask the London question again: the answer is now 285, not 270.
7. Delete a document, then ask about it again. The answer is a refusal, and saved answers that quoted it are gone from your history.
8. Optional: sign up as a second user in a private window. You see none of the first user's documents, and questions about them are refused.

## Run it

You need Node 20 or newer. I developed it on Node 24.

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. The web app runs on port 3000 and proxies `/api/*` to the Express server on port 4000.

- On first start the server downloads the embedding model (`Xenova/all-MiniLM-L6-v2`, about 23 MB) into `server/data/models/`. That needs internet once; after that it runs offline. The server logs an `embeddings_ready` line when the model is loaded. A question asked before then gets a plain "not available yet" message, not an error page.
- Everything DocChat stores lives in `server/data/` (the server resolves `DATA_DIR=./data` from its own folder): the SQLite file, uploaded files, the model cache, and a generated JWT secret. Delete the folder to start fresh.

### Production

```bash
npm run build
JWT_SECRET=<a long random value> NODE_ENV=production npm start
```

With `NODE_ENV=production` the session cookie is marked `Secure`, so put it behind HTTPS. `render.yaml` is a Render blueprint for a single Docker service with a persistent disk.

### Docker

```bash
docker compose up --build
```

Then open <http://localhost:3000>. Data lives in the `docchat-data` volume. Set `JWT_SECRET` in your shell or a `.env` file before a real deployment.

### Environment variables

Nothing needs to be set. [`.env.example`](.env.example) lists every variable the code reads, with its default. The ones you are most likely to touch:

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` / `API_PORT` | 3000 / 4000 | Web port and API port |
| `DATA_DIR` | `./data`, inside `server/` | SQLite file, uploads, model cache |
| `JWT_SECRET` | generated into `server/data/jwt-secret` | Signs the login cookie. Set it in production |
| `SIMILARITY_THRESHOLD` | 0.35 | Below this best score, DocChat refuses |
| `TOP_K` | 5 | Passages retrieved per question |
| `MAX_UPLOAD_MB` / `MAX_PAGES` | 25 / 500 | Upload limits (rebuild the web app after changing `MAX_UPLOAD_MB`) |
| `OLLAMA_HOST` / `OLLAMA_MODEL` | empty | Optional local model, see below |
| `RATE_LIMIT_AUTH` / `_UPLOAD` / `_CHAT` | 20 / 30 / 30 | Sign-ins per IP per 15 min, uploads per user per hour, questions per user per minute |

### Other commands

| Command | What it does |
| --- | --- |
| `npm test` | 57 server tests: isolation, versioning, deletion, refusal, auth, uploads, chunking and more. Offline, no model download |
| `npm run typecheck` | Type-checks server and web |
| `npm run smoke` | End-to-end check against a running server: sign-up, PDF upload, cited answer, refusal, replace, second-user isolation, delete. Add `BASE=http://localhost:3000` to go through the web proxy |
| `npm run eval` | Retrieval and refusal evaluation on the samples with the real model (numbers below) |
| `npm run bench` | Capacity benchmark: ingest and question timings on generated documents. Takes a few minutes; on a 4-core machine a 100-page PDF ingested in about 14 seconds |

## How it works

**Sign-in.** Email and password, hashed with bcrypt. The session is a JWT in an `httpOnly`, `SameSite=Lax` cookie. The browser only talks to the Next.js origin, which proxies `/api/*` to Express, so the cookie stays first-party and there is no CORS to configure.

**Ingest.** A PDF is checked by its bytes, then parsed one page at a time with pdf.js. Text pieces are regrouped into lines by position. Wide gaps between pieces stay as runs of spaces so table columns remain readable, and large vertical gaps become paragraph breaks. Running headers and footers that repeat across pages are removed. Text and Markdown files are split by heading instead of by page.

**Chunking.** Chunks never cross a page, so every chunk carries an exact page number (for text files, a section name and line range). Each page is split on paragraph boundaries into chunks of about 900 characters, and the last paragraph carries over as overlap. A run of table-like lines stays together as one block and is only split between whole rows.

**Embeddings.** Each chunk is turned into 384 numbers by `all-MiniLM-L6-v2`, running locally through `@xenova/transformers`. The vector is stored as a blob next to the chunk in SQLite. No document text leaves the machine.

**Retrieval.** The question is embedded the same way. DocChat then ranks the asking user's chunks, and only theirs, two ways: cosine similarity and BM25 keyword scoring. The two rankings are merged with reciprocal rank fusion and the top 5 are kept. You can ask across all your documents or one.

**The refusal rule.** If no chunk reaches the similarity threshold (0.35), the answer is "I could not find that in your documents." with no citations, and no model is called. One narrow exception: a chunk that contains nearly all of the question's distinctive words may pass slightly below the bar, because long lists dilute embeddings.

**Answers.** By default the answer is extractive. DocChat quotes the sentences from the top chunks that share words with the question, each tagged with its source number. Chunks scoring well below the best hit are left out. This needs nothing installed.

If `OLLAMA_HOST` and `OLLAMA_MODEL` are set, a local open-source model served by Ollama writes the answer instead, from only the retrieved chunks, and must cite `[n]` after every sentence. DocChat keeps the draft only if every sentence cites a real source and every figure in it appears in the source it cites. Anything else is thrown away and you get the extractive answer with a note saying so.

**Citations.** Every answer carries cards with the document name, version, page and the full passage, highlighted so you can find it at a glance.

**Versioning.** Uploading a file with the same name replaces the old document. Parsing and embedding happen first. Then one SQLite transaction deletes the old chunks, bumps the version and inserts the new chunks. If anything fails, the transaction rolls back and the old version stays. Re-uploading identical bytes changes nothing.

**Deletion.** Hard deletion: the document row, its chunks and vectors, the stored file, and every saved answer that quoted it.

## How I try to avoid wrong answers

A wrong answer is worse than no answer, so I stacked several checks. None of them is perfect, and the [evaluation numbers](#testing) show where they still miss.

1. **Scope.** Retrieval only ever sees your own chunks, from the current version of each document.
2. **Threshold.** Below 0.35 similarity, DocChat refuses instead of answering.
3. **Unknown words.** If the question names something that appears nowhere in your documents, the bar goes up by 0.05, and any answer that still comes through names the missing word in a warning.
4. **Quoting, not writing.** The default answer is made of sentences copied from your documents. Weakly related chunks and sentences with no overlap with the question are dropped. If the passages hold under half of the question's distinctive words, the answer says it may not answer the question.
5. **Checking the model.** With Ollama, an uncited sentence or a number missing from its source discards the whole draft.
6. **Showing the source.** Every answer shows the exact passage, so you can check it in seconds.

## What happens with awkward files

| File | What DocChat does |
| --- | --- |
| Corrupt PDF | Rejected: "This file could not be read as a PDF. It may be damaged or not really a PDF." |
| Another file renamed to `.pdf` | Rejected: "This file is named .pdf but is not a PDF." (checked by the file's bytes, not its name) |
| Password-protected PDF | Rejected with a message asking you to remove the password and upload it again |
| Scanned PDF with no text layer | Rejected: no readable text found, OCR isn't supported yet. If only some pages are scans, it is accepted with a warning naming how many pages can't be searched |
| Empty file | Rejected: "This file is empty." A file with almost no text is rejected as having nothing to search |
| Too large | Over 25 MB is rejected with the limit in the message. Over 500 pages, it asks you to split the file |
| Same name, same content | Nothing changes and the version stays the same |
| Same name, new content | Replaces the old version (v1 becomes v2), and answers come only from the new one |
| Binary data in a `.txt` or `.md` file | Rejected as not plain text |
| Word, HTML, images | Rejected. PDF, `.txt` and `.md` are supported |

## Decisions and trade-offs

**I chose SQLite with in-process vector search.** A reviewer can run the app without installing a database, and the schema is plain SQL that ports to Postgres. Search is a linear scan over one user's chunks. That is fast at take-home scale: thousands of chunks per user. It will not hold up at millions; the next step is Postgres with pgvector or a proper vector index.

**I chose local embeddings.** No key, and no document text leaves the machine. The cost: MiniLM is small and mostly English, weaker than hosted embedding models, and the first start downloads it.

**I made extractive answers the default and a local model optional.** The app works fully with nothing installed, and a quote can't invent anything. The cost is that an extractive answer is an excerpt, not a synthesis. Questions that need several passages combined or arithmetic get quoted evidence rather than a composed answer.

**I picked one global threshold.** 0.35 came from a threshold sweep in `npm run eval` on the bundled samples: at 0.30 only 7 of 10 unanswerable questions were refused, at 0.35 it was 9 of 10, and nothing answerable was lost until 0.45. It is still one number for every kind of document, and it is configurable.

**I made same-name uploads replace.** That is what the early users asked for, and it means an answer can never come from a stale version. The risk is that someone overwrites a document they meant to keep, and there is no undo yet.

**I made deletion hard.** Row, chunks, vectors, file and saved answers all go. When a user deletes something they expect it gone, and keeping soft-deleted copies would be a privacy liability.

**I used email and password with a JWT cookie.** It is the simplest auth a stranger can try without an outside identity provider. Another user's document id returns 404, not 403, so ids can't be probed. I used `bcryptjs` (pure JavaScript) instead of native `bcrypt` so `npm install` never needs a compiler.

## What I left out, and why

- **OCR for scanned PDFs.** It is a heavy dependency and often wrong on tables. I reject scans with a clear message instead of indexing empty pages.
- **Word, HTML and other formats.** PDF, text and Markdown cover the brief. Other formats are rejected with a clear message.
- **Email verification, password reset, account deletion.** Needed before real users, not for a reviewable first version.
- **CSRF tokens.** `SameSite=Lax` and JSON or multipart-only endpoints cover the common cases, but there is no second layer.
- **Background ingestion.** An upload waits until parsing and embedding finish, so a very large PDF means a long request. A job queue with progress would fix that.
- **A re-ranking model and streaming answers.** Hybrid search already finds the expected passage for every question in my eval. A cross-encoder would be the next step if that changes on real documents.
- **Shared rate limits.** Limits live in memory, so they reset on restart and aren't shared across instances.
- **Automated browser tests.** The UI is covered by type-checking, a production build, the smoke check through the web proxy, and manual walkthroughs on desktop and phone sizes.

## Biggest product risks

1. **Plausible but wrong answers.** The risk I worry about most. Retrieval can return a passage that is on topic but doesn't answer the question, and a similarity score can't tell the difference. On my held-out questions DocChat refused only 3 of 6 unanswerable ones; two of the other three carried a "may not answer" warning. Citations let the user check, but only if they do.
2. **Silent parsing loss.** Multi-column layouts, merged table cells and odd fonts can scramble text. The answer is in the PDF but not in what was indexed, and the user can't tell why DocChat says "not found". A preview of the extracted text would make that visible.
3. **Too many or too few refusals.** One threshold decides which failure users see, and it will behave differently on other document types and languages.
4. **Sensitive data at rest.** Uploaded files and SQLite are not encrypted on disk, and there is no retention policy yet.
5. **Prompt injection through documents.** In Ollama mode, document text goes into the prompt. The prompt marks it as data and every sentence must cite a source, which narrows the risk but doesn't remove it.
6. **Overwriting by accident.** A same-name upload replaces immediately, with no confirmation and no undo.
7. **Scale.** Linear search and embedding inside the upload request won't hold up with many users or large libraries.

## Testing

```bash
npm test
```

57 tests in 5 files, all passing from a fresh clone. They run offline with a stub embedder, so no model download is needed.

| File | Tests | What it proves |
| --- | --- | --- |
| `server/test/rules.test.ts` | 12 | Isolation (another user can't list, read, delete or get answers from your documents; 404 not 403), versioning (same name replaces, old chunks gone, failed replace rolls back), hard deletion, refusal below the threshold, auth |
| `server/test/features.test.ts` | 20 | Text and Markdown files, chat history and its purge on delete or replace, asking within one document, hybrid retrieval, questions about things the documents never mention, question shapes and outlines |
| `server/test/hardening.test.ts` | 10 | Rate limits, security headers, upload validation, running header removal, the embedding model not yet loaded |
| `server/test/ollama.test.ts` | 10 | The local model path with a mocked server: uncited or unsupported drafts are discarded, timeouts fall back to excerpts |
| `server/test/chunker.test.ts` | 5 | Page numbers kept, paragraph splitting with overlap, table rows kept whole |

`npm run eval` runs the real model on the three samples against questions I wrote before the first run. The current results:

| | Tuning set | Held-out set |
| --- | --- | --- |
| Expected passage in the top 5 | 18/18 | 10/10 |
| Answer cites the expected passage | 17/18 | 9/10 |
| Unanswerable questions refused | 9/10 | 3/6 |

The one tuning miss is "When is the last day to give notice of non-renewal?": DocChat quotes the 90-day notice rule but not the date it works out to, and adds an unrelated line about late invoices. The held-out refusal rate is the weakest number here, and it is the one I would work on next. This is a small set of 44 questions on three fictional documents, not a benchmark.

## AI setup

I built DocChat with Claude Code. [CLAUDE.md](CLAUDE.md) holds the standing rules every session followed: the fixed stack, the architecture decisions, the grounding, privacy, versioning and deletion rules, and the rule that those four get tests. I split the work into focused sessions (core backend, interface, hostile QA, documentation) and did not accept a claim without a test or a fresh-clone run behind it.

**One place the AI was wrong.** The first version set the refusal threshold to 0.3. It looked reasonable, and every test passed. When I had Claude build a labelled evaluation over the sample documents, it showed that at 0.3 three of ten unanswerable questions got confident-looking answers from loosely related passages. For a product where a wrong answer is worse than no answer, that was the wrong default. I raised it to 0.35 (commit `6f981c9`), and the sweep in `npm run eval` shows the trade: 9 of 10 refused, with no answerable question lost.

[docs/AI-SETUP.md](docs/AI-SETUP.md) has the main prompts, every correction I made with where it was in the code and how I verified it, and the limits of my evaluation.

## Project layout

```
server/src/   app.ts (routes) · auth.ts · documents.ts (ingest, replace, delete) · pdf.ts · textdoc.ts
              chunker.ts · embeddings.ts · retrieval.ts · answer.ts · outline.ts · samples.ts
              ratelimit.ts · db.ts · config.ts · index.ts
server/test/  rules · features · hardening · ollama · chunker tests, plus helpers
server/scripts/ smoke.ts · eval.ts · bench.ts · make-samples.ts
web/          app/ (pages) · components/ · lib/api.ts
samples/      three fictional documents and an updated version of the policy
```
