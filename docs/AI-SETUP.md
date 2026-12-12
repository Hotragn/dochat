# How I built DocChat with AI

I built DocChat with Claude Code. This page shows how I set it up, the main prompts I gave it, where it got things wrong and how I caught each one, and how I checked the result. Every commit, file and number below can be checked in this repo.

Related: [README](../README.md) · [CLAUDE.md](../CLAUDE.md) · [References](REFERENCES.md)

## 1. My setup

**Tool.** Claude Code in the terminal, working directly in this repository.

**Standing rules.** [CLAUDE.md](../CLAUDE.md) at the repo root is read by every session before it does anything. In short, it says:

- The stack is fixed: TypeScript, Next.js with Tailwind, Express. One command to run, no paid services.
- SQLite for users, documents and chunks. Local embeddings with `Xenova/all-MiniLM-L6-v2` (384 dimensions), stored as blobs, cosine search in process, scoped to the asking user.
- Answers from open-source models only. Extractive by default; a local Ollama model only if `OLLAMA_HOST` and `OLLAMA_MODEL` are set, and anything uncited falls back to extractive.
- Below the similarity threshold, answer "I could not find that in your documents". Every answer cites document, page and passage.
- Every query is scoped by `user_id`. Same-name upload replaces in one transaction. Deletion is hard deletion.
- PDFs are parsed per page with pdf.js, chunked on paragraphs with overlap, and table lines stay intact.
- Tests are required for isolation, versioning, deletion and refusal.

I wrote those rules before any code, so I never had to repeat them in prompts, and I could point back to them when Claude drifted.

**Focused phases.** I didn't run one long session that did everything. I ran separate sessions, each with one job and one written brief, in this order:

1. Core backend: schema, ingest, retrieval, answers, auth, tests.
2. Interface and identity: the Next.js app, citations, empty states, accessibility.
3. Hostile QA: fresh clone, try to break it with awkward files and a second user, fix what breaks.
4. Documentation: this page and the README, with every command rerun.

Each session started by reading CLAUDE.md and the current code, so nothing depended on memory of an earlier chat.

**My rule: no claim without evidence.** A feature counted as done only when a test covered it or a fresh-clone run showed it working. That rule caught most of the corrections in section 3.

## 2. The main prompts

These are close paraphrases of what I asked for. Each one names the technology and the rule, because vague asks get vague code.

**Architecture**

```text
Build the backend in Express and TypeScript with better-sqlite3.
Parse PDFs one page at a time with pdfjs-dist and keep the page number on
every chunk. Never let a chunk cross a page. Chunk on paragraph boundaries,
around 900 characters, with the last paragraph carried over as overlap.
Rebuild lines from text item positions; keep wide gaps as spaces so table
columns survive, and keep runs of table-like lines together as one block,
splitting only between whole rows.
Embed locally with @xenova/transformers and Xenova/all-MiniLM-L6-v2
(384 dims, normalised), store vectors as Float32 blobs, and rank by cosine
similarity over the asking user's chunks only: WHERE user_id = ?.
```

**Grounding**

```text
A wrong answer is worse than no answer. If the best chunk's similarity is
below SIMILARITY_THRESHOLD, return exactly "I could not find that in your
documents." with no citations and do not call any model.
Every answer must carry citations with document name, version, page and the
exact passage text.
Default answer: extractive, built only from sentences in the top chunks.
If OLLAMA_HOST and OLLAMA_MODEL are set, send only the retrieved chunks,
numbered, and require [n] after every sentence. If any sentence is uncited
or cites a source that doesn't exist, discard the draft and fall back to
the extractive answer with a note saying so.
```

**Privacy, versioning and deletion**

```text
Every query that touches documents, chunks or history is keyed by the
user id from the verified JWT. Another user's document id must return 404,
not 403, so ids can't be probed.
Uploading a file with the same name replaces the document: parse and
embed first, then in ONE SQLite transaction delete the old chunks, bump the
version and insert the new chunks. If anything fails, roll back and leave
the old version untouched. Delete the old file only after commit.
Deletion is hard: row, chunks, vectors and stored file, nothing kept.
```

**Evaluation**

```text
Write vitest tests for the four rules that matter most: a second user
cannot list, read, delete or get answers from my documents; a same-name
upload replaces and old chunks are gone, and a failed replace rolls back;
a deleted document is unanswerable; an unrelated question is refused.
Use a stub embedder so tests run offline.
Add a smoke script that drives the real HTTP API end to end: sign up,
upload a generated multi-page PDF, cited answer, refusal, replace, second
user isolation, delete.
Then clone the repo fresh, npm install, test, typecheck, build and run the
smoke script against the production build. Report the real output.
```

## 3. Where I corrected Claude

### The refusal bar was too low

- **Mistake:** the first config set `SIMILARITY_THRESHOLD` to 0.3 (`server/src/config.ts`). Every test passed.
- **How I caught it:** I had Claude build a labelled evaluation over the sample documents (`server/scripts/eval.ts`), with questions written before the first run. At 0.3, three of ten unanswerable questions got answers built from loosely related passages.
- **What I told it:** raise the default to the lowest value that refuses those without losing answerable questions, and keep the sweep in the eval output so the trade-off stays visible.
- **Verified:** commit `6f981c9` set 0.35. Today's sweep: at 0.30, 18/18 answerable answered and 7/10 unanswerable refused; at 0.35, 18/18 and 9/10.

### Extractive answers quoted weakly related chunks

- **Mistake:** `extractiveAnswer` in `server/src/answer.ts` took the top three chunks whatever their scores. When a chunk had no sentence sharing a word with the question, it quoted that chunk's first line anyway. Answers padded out with off-topic lines look confident and are wrong.
- **What I told it:** drop chunks scoring below 0.8 of the top score, quote only sentences that share a content word with the question, allow the first-line fallback for the top chunk only, and cite only the chunks actually quoted.
- **Verified:** commit `9e25bed`, together with the smoke script that checks the cited passage.

### The first design reached for proprietary model APIs

- **Mistake:** the first scaffold (`02abb7b`) and answer code (`3841895`, `server/src/answer.ts`) wired answer generation to two hosted, proprietary model APIs behind API keys in `.env.example`, with extractive answers only as the no-key fallback.
- **What I told it:** open-source models only. The default needs no key and no download beyond the embedding model. A local open-source model through Ollama is optional, and its output is checked for citations like everything else.
- **Verified:** commit `4a1f2ae` removed those code paths and variables. `server/test/ollama.test.ts` covers the Ollama path with a mocked server (10 tests), and a repo-wide search finds no proprietary model references.

### pdf.js was torn down the wrong way

- **Mistake:** `parsePdf` in `server/src/pdf.ts` awaited `getDocument(...).promise` and then destroyed the document. The loading task that owns the pdf.js worker was never kept, so it was never destroyed.
- **What I told it:** keep the loading task and destroy that in `finally`, which tears down the document and its worker together.
- **Verified:** commit `a996e12`, where the fix landed with the first test suite. That suite parses many generated PDFs in one process.

### Clean installs failed in two ways

- **better-sqlite3 13.x** needed a C++ toolchain when installed from the lockfile, because npm ran `node-gyp rebuild` despite the prebuilt binaries. I had Claude pin 12.x, which uses the standard prebuild path (`3e84b91`). Verified by a clean install.
- **ENOSPC.** The first clean-install check ran in `/tmp`, which on my machine is a 512 MB tmpfs, and npm ran out of space. I told Claude to run fresh-clone installs inside the workspace with `TMPDIR` pointed there. That is how every fresh-clone check since has run.

### Later corrections, found by QA and walkthroughs

| What was wrong | Where | Fix and check |
| --- | --- | --- |
| "What was the revenue of the Antarctica region?" passed the bar at 0.357 and returned another region's table with no warning | `answer.ts`, `retrieval.ts` | A question word found in no searched chunk raises the bar by 0.05 and is named in a warning (`28b7cef`). Tests in `features.test.ts` |
| A line like "than January 15, 2029." was classed as a table row, so the answer quoted a sentence without its date | `chunker.ts` | Lines that start lower case or end a sentence are prose (`49dffa9`). New chunker test |
| Model answers could number `[n]` differently from the citation cards | `answer.ts` | Markers are renumbered to match the cards (`4a1f2ae`). Test in `ollama.test.ts` |
| A suggested question was offered at upload, then refused when clicked | `documents.ts` | Suggestions go through the same answer path as a click, with a margin (`54166ae`) |
| Uploads over 10 MB through the web proxy were cut off, hung, then failed with a 500 | `web/next.config.mjs` | Proxy body limit raised to the upload limit, and the panel rejects oversize files first (`2468cf3`) |
| The chat crashed in newer Chromium because `scrollIntoView` returned a Promise that React treated as a cleanup | `web/components/Chat.tsx` | Effect no longer returns it (`7630de7`). Found in a headless browser walkthrough |
| "What is this document about?" returned running headers twice | `answer.ts` | Overview skips repeated lines and bare headings (`474b36c`). New test |
| A fresh-clone `npm test` failed two isolation tests on a busy machine at vitest's 5 s default | `server/vitest.config.ts` | 20 s per test (`e48f3fa`). Fresh-clone run passes |
| The README said data lived in `./data`; a fresh-clone run showed it in `server/data` | `README.md` | Corrected after running every command as written |

## 4. Better ways I pushed for

When Claude proposed something, I asked for the alternatives with their trade-offs, then chose. The main ones:

- **Database.** Postgres with pgvector is the production answer. I chose SQLite now because a reviewer can run it with no setup, and I kept the schema plain SQL so moving later is a migration, not a rewrite.
- **Vector search.** A vector database or an approximate index would scale further. I chose a linear cosine scan over one user's chunks, because per-user libraries are small and the `user_id` filter is enforced in the same query. I state the limit in the README: thousands of chunks per user, not millions.
- **Retrieval quality.** Embeddings alone can blur exact terms like error codes, names and amounts, which are exactly what people ask about in contracts and manuals. I pushed for hybrid retrieval: BM25 alongside cosine, merged with reciprocal rank fusion, still scoped to the user. On my small eval both reach 100% recall at 5, so the gain is not proven yet.
- **Answer generation.** A required LLM writes nicer answers but needs a key or a big download, and it can invent things. I chose an extractive default that only quotes, with an optional local model whose output is discarded unless every sentence is cited and its figures appear in the cited source.

## 5. How I evaluated

**Unit and integration tests.** `npm test` runs 57 tests in 5 files, offline, with a stub embedder:

- `rules.test.ts` (12): isolation (list, read, delete, answer, 404 not 403), versioning and rollback, hard deletion, refusal, auth.
- `features.test.ts` (20): text and Markdown files, history purge on delete or replace, scoped asking, hybrid ranking, missing-word warnings, overviews.
- `hardening.test.ts` (10): rate limits, headers, upload validation, header and footer stripping, model not yet loaded.
- `ollama.test.ts` (10): uncited or unsupported drafts discarded, timeouts and errors fall back, injection-shaped text kept as data.
- `chunker.test.ts` (5): page numbers, paragraph overlap, tables kept whole.

**Smoke journey.** `npm run smoke` drives the real HTTP API with 12 checks: sign-up cookie, upload, cited answer, refusal, replace to v2, answers from v2 only, second user can't retrieve or delete, delete, unanswerable after delete, logout.

**Fresh-clone check.** For this documentation pass I cloned the repo into a new folder and ran `npm install`, `npm test` (57 passed), `npm run typecheck`, `npm run build`, then `npm start` with `NODE_ENV=production` and `BASE=http://localhost:3000 npm run smoke` through the web proxy (12 of 12 passed). I also walked through the README's two-minute test and the edge-case table over HTTP.

**Retrieval, citation and refusal.** `npm run eval` runs the real embedding model over the three samples:

| | Tuning set | Held-out set |
| --- | --- | --- |
| Expected passage in the top 5 | 18/18 | 10/10 |
| Answer cites the expected passage | 17/18 | 9/10 |
| Unanswerable questions refused | 9/10 | 3/6 |

**Honest limits.**

- The question set is small (44 questions), written by me, on three fictional documents. It shows the pipeline behaves; it doesn't prove it works on your documents.
- I chose the threshold by judgement from the sweep on the tuning set. The held-out set refused only 3 of 6 unanswerable questions, so the bar does not generalise as well as the tuning numbers suggest.
- "Cites the expected passage" means the cited chunk contains an expected phrase. Nobody has judged whether each answer is fully supported.
- Ollama mode is tested only with a mocked server. I haven't measured a real local model's answers.

**What I would measure next:** a larger labelled set of real documents and questions, split by document type, measuring recall at k, citation accuracy judged by a person, and refusal precision and recall. Then I'd set the threshold per document type from those numbers instead of by eye.
