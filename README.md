# Chat With Your Documents

Sign up, upload your own PDFs, and ask questions in plain language. Every answer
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

- The first start downloads the embedding model (~25 MB, `Xenova/all-MiniLM-L6-v2`) into `data/models/`. This needs internet once; after that it runs offline. The server logs `Embedding model ready.` when it's done.
- Everything the app stores lives in `./data` (SQLite file, uploaded PDFs, model cache, an auto-generated JWT secret). Delete the folder to reset.
- Optional: copy `.env.example` to `.env`. Set `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` to have a language model write the answers. Without a key you get extractive answers (see below).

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
                                                   └─ LLM (optional) or extractive answer
```

**Auth.** Email + password (bcrypt), session in a JWT stored in an `httpOnly`, `SameSite=Lax` cookie (`Secure` in production). The browser only talks to the Next.js origin, which proxies `/api/*`, so the cookie is first-party and no CORS is needed.

**Ingestion.** PDFs are parsed one page at a time. Text items are regrouped into lines by position; wide horizontal gaps are kept as multiple spaces so table columns stay visible, and large vertical gaps become paragraph breaks. Chunks are built per page (so the page number is always exact), split on paragraph boundaries to about 900 characters, with the last paragraph carried over as overlap. Runs of table-like lines are kept together as one block and only split by whole rows if they exceed the chunk size. Each chunk is embedded and stored as a Float32 blob.

**Versioning.** Uploading a file with the same name as an existing document replaces it. Parsing and embedding happen first; then, in one SQLite transaction, the old chunks are deleted, the version is incremented and the new chunks are inserted. The old stored file is removed after commit. If anything fails, the transaction rolls back and the previous version is untouched (tested). The version shows as a badge in the UI and in every citation.

**Deletion.** Hard delete: chunks, document row and stored file are all removed.

**Privacy.** Every query that touches documents or chunks is keyed by the user id from the verified session. The chunk-reading query has `WHERE c.user_id = ?`. Another user's document id returns 404, not 403, so ids can't be probed. Same-named files for different users are independent.

**Answering.**
1. The question is embedded and compared (cosine) against only the asking user's chunks; the top `TOP_K` (5) are kept.
2. **Grounding rule:** if no chunk reaches `SIMILARITY_THRESHOLD` (default 0.3), the answer is *"I could not find that in your documents."* with no citations, and the LLM is never called.
3. With an API key, the surviving chunks (and only those) go to the model, numbered, with instructions to answer only from them and cite `[n]`. The reply is shown only if it cites at least one valid source; an uncited reply is discarded, a "not found" reply is passed through as a refusal, and if the provider errors the app falls back to extractive with a note.
4. Without a key (or on fallback), the answer is the sentences from the top chunks that share content words with the question, tagged with their source number. Chunks scoring well below the best hit are left out.
5. Each citation card carries the document name, version, page and the full chunk text.

## Decisions and trade-offs

- **SQLite + in-process cosine search.** Zero setup and the schema is plain SQL that ports to Postgres. Search is a linear scan over the user's chunks, which is fine for thousands of chunks and not for millions. The next step would be pgvector or a vector index.
- **Local embeddings.** No key and no data leaving the machine for retrieval. MiniLM is small and English-centric; retrieval quality is below hosted embedding models, and the cost is a one-time model download and slower cold start.
- **Extractive fallback instead of failing.** The app is fully usable offline, but extractive answers are excerpts, not synthesis. Questions that need combining several passages or arithmetic get quoted evidence, not a composed answer.
- **Threshold is a single global number.** 0.3 is a starting point I picked from a handful of probes, not a tuned value. Too low risks weak matches being treated as answers; too high refuses answerable questions. It is configurable. The real fix is an evaluation set of questions per document type.
- **Uncited LLM output is discarded.** This trades some answers for verifiability. It checks that a citation exists and is in range, not that the claim is actually supported by that passage.
- **`bcryptjs`** (pure JS) rather than native `bcrypt`, to keep `npm install` free of compile steps. Slightly slower hashing.
- **Next.js rewrites as the API proxy** keeps cookies first-party and CORS out of the picture.
- **Stateless chat.** Each question is answered independently; there is no conversation memory, so follow-ups like "and the second one?" won't work. This also means no chat history is stored.

## What was left out, and why

- **Scanned/image-only PDFs (OCR).** They are rejected with a clear message instead of being indexed as empty. OCR is a heavy dependency.
- **Non-PDF formats** (Word, text, HTML). The brief centres on PDFs.
- **Rate limiting, email verification, password reset, account deletion.** Not needed for a reviewable take-home; all are required before real users. Login has no brute-force protection today.
- **CSRF tokens.** Mitigated by `SameSite=Lax` and JSON/multipart-only endpoints, but not defence in depth.
- **Streaming answers, saved chat history, searching within one document, re-ranking, hybrid keyword + vector search.** Hybrid search in particular would help with exact identifiers, part numbers and names that embeddings handle poorly.
- **Background ingestion.** Upload blocks until parsing and embedding finish, so very large PDFs make for a long request. A job queue with progress would fix that.
- **Table understanding.** Tables are kept intact as text, but column structure is only approximated from positions; merged cells and multi-line cells can come out jumbled.
- **Automated browser tests.** The UI is covered by type-checking, a production build and the API smoke check through the web proxy, not by UI tests.

## Biggest product risks

1. **Plausible-but-wrong answers.** Retrieval can return a passage that is topically close but doesn't answer the question, and a similarity score can't tell the difference. Citations let the user check, but the user has to actually check. Mitigations to build: an eval set, answer-support verification, and surfacing the score or confidence.
2. **Silent parsing loss.** Multi-column layouts, tables, headers/footers and odd fonts can scramble text, so the answer exists in the PDF but not in what was indexed. Users won't know why the app says "not found". A per-document "extracted text preview" would make this diagnosable.
3. **Over-refusal vs. under-refusal.** The threshold decides which of the two failures users see, and it will behave differently on different document types and languages.
4. **Data sensitivity.** Users upload private documents. With an API key set, retrieved passages are sent to that provider. Encryption at rest, retention policy and clear disclosure are all missing. Stored files and SQLite are unencrypted on disk.
5. **Prompt injection through documents.** Document text goes into the LLM prompt. The prompt marks it as data and requires citations, which reduces but doesn't eliminate the risk.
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
