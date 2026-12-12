# Chat With Your Documents — build notes for AI assistants

## What this is
A take-home product: anyone can sign up, upload their own documents, and ask
questions in plain language. Answers must show where they came from. A wrong
answer is worse than no answer.

## Stack (fixed by the brief)
- TypeScript throughout
- Frontend: Next.js + Tailwind CSS
- Backend: Express
- Everything else is our choice; keep it runnable with one command and no
  paid services required.

## Architecture decisions (do not relitigate without a reason)
- SQLite (better-sqlite3) for users, documents, chunks. Zero setup for the
  reviewer; the schema ports to Postgres later.
- Embeddings run locally with @xenova/transformers
  (Xenova/all-MiniLM-L6-v2, 384 dims). No API key needed to run the app.
  Vectors stored as blobs; cosine search in-process, scoped to the asking
  user's chunks only. Fine at take-home scale; note the trade-off in README.
- Answer generation: open-source models only, no API keys. By default the
  answer is extractive, built from the top chunks, with citations. If
  OLLAMA_HOST and OLLAMA_MODEL are set, a local model writes the answer from
  ONLY the retrieved chunks and must cite every sentence; anything uncited
  falls back to the extractive answer. The app must fully work with nothing set.
- Grounding rule: if the best retrieval score is below threshold, answer
  "I could not find that in your documents" instead of guessing. Every
  answer carries citations: document name + page number + the exact passage.
- Privacy: every query is scoped by user_id. A user can never retrieve,
  list, or delete another user's documents or chunks. Auth is email +
  bcrypt-hashed password, JWT in an httpOnly cookie.
- Versioning: uploading a file with the same name as an existing document
  replaces it. Old chunks are deleted in the same transaction, so answers
  never come from a stale version. Keep a version number and show it.
- Deletion is hard deletion: document row, chunks, and stored file all go.
- PDFs are long and full of tables: parse per page with pdfjs-dist, keep
  page numbers on every chunk, chunk on paragraph boundaries with overlap,
  and keep table-ish lines intact rather than shredding them.

## Working rules
- Commit in small, meaningful steps with clear messages.
- No secrets in the repo. .env.example documents every variable.
- Write tests for the isolation, versioning, deletion, and refusal rules.
- README must cover: how to run, how it works, decisions and trade-offs,
  what was left out and why, biggest product risks.
