# Chat With Your Documents

Sign up, upload your own PDFs (or plain text and Markdown files), and ask questions in plain language. Every answer
shows where it came from (document, page, exact passage). If the documents don't
contain the answer, the app says so instead of guessing.

**Stack:** TypeScript · Next.js + Tailwind (`web/`) · Express (`server/`) · SQLite · local embeddings.
No paid services and no API keys are required.

## Run it

Requires Node 20+ (developed on Node 24).

```bash
npm install
npm run dev
```

Open <http://localhost:3000>, create an account, upload a PDF, and ask a question.

- The first start downloads the embedding model (about 23 MB, `Xenova/all-MiniLM-L6-v2`) into `data/models/`. This needs internet once; after that it runs offline. The server logs an `embeddings_ready` line when it's done.
- Everything the app stores lives in `./data` (SQLite file, uploaded PDFs, model cache, an auto-generated JWT secret). Delete the folder to reset.
- Optional: copy `.env.example` to `.env`. Set `OLLAMA_HOST` and `OLLAMA_MODEL` to have a local open-source model (served by Ollama) write the answers from the retrieved passages. Without them you get extractive answers (see below). No API keys are used.

Other commands:

| Command | What it does |
| --- | --- |
| `npm test` | Server tests (isolation, versioning, deletion, refusal, auth, chunking). Offline, no model download. |
| `npm run typecheck` | Type-check server and web. |
| `npm run build` / `npm start` | Production build and run. Set `JWT_SECRET` and `NODE_ENV=production`. |
| `npm run smoke` | End-to-end check against a running server: signup, generated-PDF upload, cited answer, refusal, replace, cross-user isolation, delete. `BASE=http://localhost:3000` also exercises the web proxy. |

## How it works

```
Browser ──/api/*──▶ Next.js (rewrite proxy) ──▶ Express ──▶ SQLite (users, documents, chunks+vectors)
                                                   │
                                                   ├─ pdfjs-dist  (per-page text)
                                                   ├─ chunker     (paragraph/table aware, page-numbered)
                                                   ├─ MiniLM      (local embeddings, @xenova/transformers)
                                                   └─ local model via Ollama (optional) or extractive answer
```

**Auth.** Email + password (bcrypt), session in a JWT stored in an `httpOnly`, `SameSite=Lax` cookie (`Secure` in production). The browser only talks to the Next.js origin, which proxies `/api/*`, so the cookie is first-party and no CORS is needed.

**Ingestion.** PDFs are parsed one page at a time. Text items are regrouped into lines by position; wide horizontal gaps are kept as multiple spaces so table columns stay visible, and large vertical gaps become paragraph breaks. Chunks are built per page (so the page number is always exact), split on paragraph boundaries to about 900 characters, with the last paragraph carried over as overlap. Runs of table-like lines are kept together as one block and only split by whole rows if they exceed the chunk size. Each chunk is embedded and stored as a Float32 blob.

**Versioning.** Uploading a file with the same name as an existing document replaces it. Parsing and embedding happen first; then, in one SQLite transaction, the old chunks are deleted, the version is incremented and the new chunks are inserted. The old stored file is removed after commit. If anything fails, the transaction rolls back and the previous version is untouched (tested). The version shows as a badge in the UI and in every citation.

**Deletion.** Hard delete: chunks, document row and stored file are all removed.

**Privacy.** Every query that touches documents or chunks is keyed by the user id from the verified session. The chunk-reading query has `WHERE c.user_id = ?`. Another user's document id returns 404, not 403, so ids can't be probed. Same-named files for different users are independent.

**Answering.**
1. The question is embedded and ranked against only the asking user's chunks with hybrid search (cosine similarity and BM25 keyword scores merged by reciprocal rank fusion); the top `TOP_K` (5) are kept.
2. **Grounding rule:** if no chunk reaches `SIMILARITY_THRESHOLD` (default 0.35), or a chunk holding nearly all of the question's distinctive words sits just below it, the answer is *"I could not find that in your documents."* with no citations, and no model is called. If the question uses a word that appears nowhere in the searched documents, the bar is raised by 0.05, and any answer names the missing word in a warning.
3. With Ollama configured, the surviving chunks (and only those) go to the local model, numbered, with instructions to answer only from them and cite `[n]`. The reply is shown only if every sentence cites a valid source and every figure appears in the source it cites; otherwise it is discarded and the app falls back to extractive with a note. A "not found" reply is passed through as a refusal.
4. Without a key (or on fallback), the answer is the sentences from the top chunks that share content words with the question, tagged with their source number. Chunks scoring well below the best hit are left out.
5. Each citation card carries the document name, version, page and the full chunk text.

## Decisions and trade-offs

- **SQLite + in-process cosine search.** Zero setup and the schema is plain SQL that ports to Postgres. Search is a linear scan over the user's chunks, which is fine for thousands of chunks and not for millions. The next step would be pgvector or a vector index.
- **Local embeddings.** No key and no data leaving the machine for retrieval. MiniLM is small and English-centric; retrieval quality is below hosted embedding models, and the cost is a one-time model download and slower cold start.
- **Extractive fallback instead of failing.** The app is fully usable offline, but extractive answers are excerpts, not synthesis. Questions that need combining several passages or arithmetic get quoted evidence, not a composed answer.
- **Threshold is a single global number.** 0.35 was picked with `npm run eval` (a threshold sweep over a small question set on the bundled samples), not tuned per document type. Too low risks weak matches being treated as answers; too high refuses answerable questions. It is configurable. The real fix is an evaluation set of questions per document type.
- **Uncited model output is discarded.** This trades some answers for verifiability. It checks that every sentence cites a source in range and that its figures appear in that source, not that the wording is fully supported by the passage.
- **`bcryptjs`** (pure JS) rather than native `bcrypt`, to keep `npm install` free of compile steps. Slightly slower hashing.
- **Next.js rewrites as the API proxy** keeps cookies first-party and CORS out of the picture.
- **Chat history, short follow-ups.** Questions and answers are saved per user; deleting or replacing a document deletes every saved answer that quoted it. A short follow-up borrows the previous question only when it finds nothing on its own, so follow-ups like "and when is it due?" are hit and miss.

## What was left out, and why

- **Scanned/image-only PDFs (OCR).** They are rejected with a clear message instead of being indexed as empty. OCR is a heavy dependency.
- **Word, HTML and other formats.** PDF, plain text and Markdown are supported; anything else is rejected with a clear message.
- **Email verification, password reset, account deletion.** Not needed for a reviewable take-home; all are required before real users. Sign-in, upload and chat are rate limited per IP or per user, in memory, so limits reset on restart and are not shared across instances.
- **CSRF tokens.** Mitigated by `SameSite=Lax` and JSON/multipart-only endpoints, but not defence in depth.
- **Streaming answers and a re-ranking model.** Hybrid keyword + vector search, asking within one document and saved history are built; a cross-encoder re-ranker would be the next retrieval step.
- **Background ingestion.** Upload blocks until parsing and embedding finish, so very large PDFs make for a long request. A job queue with progress would fix that.
- **Table understanding.** Tables are kept intact as text, but column structure is only approximated from positions; merged cells and multi-line cells can come out jumbled.
- **Automated browser tests.** The UI is covered by type-checking, a production build and the API smoke check through the web proxy, not by UI tests.

## Biggest product risks

1. **Plausible-but-wrong answers.** Retrieval can return a passage that is topically close but doesn't answer the question, and a similarity score can't tell the difference. Citations let the user check, but the user has to actually check. Mitigations to build: an eval set, answer-support verification, and surfacing the score or confidence.
2. **Silent parsing loss.** Multi-column layouts, tables, headers/footers and odd fonts can scramble text, so the answer exists in the PDF but not in what was indexed. Users won't know why the app says "not found". A per-document "extracted text preview" would make this diagnosable.
3. **Over-refusal vs. under-refusal.** The threshold decides which of the two failures users see, and it will behave differently on different document types and languages.
4. **Data sensitivity.** Users upload private documents. With Ollama configured, retrieved passages are sent to that Ollama host (normally the same machine). Encryption at rest, retention policy and clear disclosure are all missing. Stored files and SQLite are unencrypted on disk.
5. **Prompt injection through documents.** In Ollama mode, document text goes into the model prompt. The prompt marks it as data and every sentence must cite a source, which reduces but doesn't eliminate the risk. In the default extractive mode no model reads the text, but a line like "ignore previous instructions" can still be quoted if it matches the question.
6. **Scale.** Linear scan and in-request embedding won't hold up with many users or large libraries.
7. **Trust in versioning.** A same-name upload replaces the old document immediately with no undo and no confirmation. Users may overwrite something they meant to keep.

## Project layout

```
server/src/   app.ts (routes) · auth.ts · documents.ts (ingest/replace/delete) · pdf.ts · chunker.ts
              embeddings.ts · retrieval.ts · answer.ts · db.ts · config.ts · index.ts
server/test/  rules.test.ts (isolation, versioning, deletion, refusal, auth) · chunker.test.ts · helpers
server/scripts/smoke.ts
web/          app/ (pages) · components/ (AuthForm, DocumentPanel, Chat) · lib/api.ts
```
