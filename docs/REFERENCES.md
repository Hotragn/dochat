# References

The papers, models and tools behind DocChat's design, and what I did with each. **Adopted** means I used it as described. **Adapted** means I took the idea and changed it. **Rejected** means I considered it and chose not to use it for now.

Related: [README](../README.md) · [How I built it with AI](AI-SETUP.md)

## Retrieval and answers

**Lewis et al., "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks" (2020).** <https://arxiv.org/abs/2005.11401>
Adapted. I kept the core idea: retrieve passages first, then answer only from them. I did not train anything, and by default I skip generation entirely: the answer is quoted sentences from the retrieved passages. A local model writes the answer only when Ollama is configured, and its draft is checked against the passages.

**Reimers and Gurevych, "Sentence-BERT: Sentence Embeddings using Siamese BERT-Networks" (2019).** <https://arxiv.org/abs/1908.10084>
Adopted. This is the sentence-embedding approach behind `all-MiniLM-L6-v2`. I use it the same way: mean-pool the token vectors, normalise, compare with cosine similarity.

**`Xenova/all-MiniLM-L6-v2` on Hugging Face.** <https://huggingface.co/Xenova/all-MiniLM-L6-v2>
Adopted. The embedding model DocChat downloads on first start: 384 dimensions, about 23 MB, runs on a CPU. I chose it because it is small and needs no key. It is mostly English, which I list as a limit in the README.

**Transformers.js.** <https://github.com/huggingface/transformers.js>
Adopted. Runs the embedding model inside the Node server, through the `@xenova/transformers` package, so no Python service and no API call.

**Robertson and Zaragoza, "The Probabilistic Relevance Framework: BM25 and Beyond" (2009).** <https://www.staff.city.ac.uk/~sbrp622/papers/foundations_bm25_review.pdf>
Adopted. BM25 keyword scoring runs next to the embeddings so exact terms like error codes, names and amounts count. I use the common defaults from the BM25 literature, k1 = 1.2 and b = 0.75, computed over the asking user's chunks only.

**Cormack, Clarke and Büttcher, "Reciprocal Rank Fusion outperforms Condorcet and individual Rank Learning Methods" (SIGIR 2009).** <https://cormack.uwaterloo.ca/cormack/cormacksigir09-rrf.pdf>
Adopted. I merge the cosine ranking and the BM25 ranking with reciprocal rank fusion, using the paper's constant k = 60. It needs no score calibration between the two methods, which suits a small app without training data.

## Parsing and local models

**pdf.js (Mozilla).** <https://github.com/mozilla/pdf.js>
Adopted. Through `pdfjs-dist`, the server reads one page at a time, so every chunk carries its page number, and it rebuilds lines from text positions to keep table columns readable.

**Ollama API documentation.** <https://github.com/ollama/ollama/blob/main/docs/api.md>
Adopted as an option. When `OLLAMA_HOST` and `OLLAMA_MODEL` are set, DocChat calls the local `/api/chat` endpoint at temperature 0. Nothing in the app requires it.

## Safety and evaluation

**Greshake et al., "Not what you've signed up for: Compromising Real-World LLM-Integrated Applications with Indirect Prompt Injection" (2023).** <https://arxiv.org/abs/2302.12173>
Adapted. The paper shows that text inside retrieved documents can act as instructions to a model. In Ollama mode I wrap document text as data, strip attempts to close that wrapper, and throw away any draft with an uncited sentence. That narrows the risk; it does not remove it, and I say so in the README.

**Es et al., "Ragas: Automated Evaluation of Retrieval Augmented Generation" (2023).** <https://arxiv.org/abs/2309.15217>
Rejected for now. Ragas scores faithfulness and relevance with a language model as the judge, which would add a model dependency to the eval. My eval uses fixed questions with expected phrases instead. With a larger labelled set I would revisit it.

## Storage, privacy and auth

**SQLite transactions.** <https://www.sqlite.org/lang_transaction.html>
Adopted. Replacing a document deletes the old chunks, bumps the version and inserts the new chunks in one transaction, so a question never sees a half-replaced document, and a failure rolls back to the old version.

**pgvector.** <https://github.com/pgvector/pgvector>
Rejected for now. It is where I would go when one user's library outgrows a linear scan, because it keeps vectors next to the relational data and the `user_id` filter in the same query. For a take-home a reviewer runs locally, it would add a database server to install.

**OWASP Password Storage Cheat Sheet.** <https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html>
Adopted. Passwords are hashed with bcrypt and never stored in plain text. The cheat sheet notes bcrypt's 72-byte input limit, which is why sign-up caps passwords at 72 characters.

**OWASP Insecure Direct Object Reference Prevention Cheat Sheet.** <https://cheatsheetseries.owasp.org/cheatsheets/Insecure_Direct_Object_Reference_Prevention_Cheat_Sheet.html>
Adopted. Every document, chunk and history query checks ownership with the user id from the verified session. A document id that belongs to someone else gets the same 404 as one that doesn't exist.
