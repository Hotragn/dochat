"use client";
import { Fragment, useEffect, useRef, useState } from "react";
import { api, answerWithSources, where, type Answer, type Citation, type Doc, type Turn } from "@/lib/api";

type Row = { key: string; id?: number; question: string; answer?: Answer; error?: string; documentId: number | null };
export interface AskRequest { question: string; documentId: number | null; nonce: number }

const citeId = (key: string, n: number) => `cite-${key}-${n}`;

/** Answer text with its [n] markers turned into links that jump to (and briefly mark) citation card n. */
function AnswerText({ text, rowKey, count }: { text: string; rowKey: string; count: number }) {
  const jump = (n: number) => (e: React.MouseEvent) => {
    const el = document.getElementById(citeId(rowKey, n));
    if (!el) return;
    e.preventDefault();
    el.scrollIntoView({ block: "nearest" });
    el.classList.remove("flash");
    void el.offsetWidth; // restart the animation
    el.classList.add("flash");
    el.focus({ preventScroll: true });
  };
  return (
    <p className="whitespace-pre-wrap font-serif text-[1.05rem] leading-relaxed text-ink">
      {text.split(/(\[\d+\])/g).map((part, i) => {
        const m = /^\[(\d+)\]$/.exec(part);
        const n = m ? Number(m[1]) : 0;
        if (!m || n < 1 || n > count) return <Fragment key={i}>{part}</Fragment>;
        return (
          <a key={i} href={`#${citeId(rowKey, n)}`} onClick={jump(n)} aria-label={`Source ${n}`}
            className="mx-px inline-grid h-[1.15rem] min-w-[1.15rem] -translate-y-[0.35em] place-items-center rounded-sm bg-verdigris-wash px-1 align-baseline font-sans text-[11px] font-semibold text-verdigris-deep no-underline hover:bg-verdigris hover:text-white">
            {n}
          </a>
        );
      })}
    </p>
  );
}

function CitationCard({ n, c, rowKey }: { n: number; c: Citation; rowKey: string }) {
  const [open, setOpen] = useState(false);
  const passage = c.passage.trim();
  const long = passage.length > 320;
  const shown = open || !long ? passage : passage.slice(0, 320).trimEnd() + "…";
  // Highlight each paragraph separately so blank lines read as spacing, not as stray marker stubs.
  // Trailing spaces are trimmed per line; inner spacing stays so table columns keep their shape.
  const paras = shown.split(/\n\s*\n/).map((p) => p.replace(/[ \t]+$/gm, "")).filter((p) => p.trim());
  return (
    <li id={citeId(rowKey, n)} tabIndex={-1} className="rounded-md border border-rule bg-sheet p-3 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="grid h-5 min-w-5 place-items-center rounded-sm bg-verdigris px-1 text-[11px] font-semibold text-white" aria-hidden="true">{n}</span>
        <span className="sr-only">Source {n}:</span>
        <span className="min-w-0 break-words font-medium">{c.document}</span>
        <span className="font-mono text-xs text-ink-soft">{where(c)}</span>
      </div>
      <blockquote className="mt-2 space-y-2 border-l-2 border-marker-edge pl-3 font-serif text-[0.95rem] leading-relaxed text-ink">
        {paras.map((p, i) => <p key={i}><span className="marked whitespace-pre-wrap">{p}</span></p>)}
      </blockquote>
      {long && (
        <button onClick={() => setOpen(!open)} aria-expanded={open} className="mt-1.5 text-xs font-medium text-verdigris hover:underline">
          {open ? "Show less" : "Show the full passage"}
        </button>
      )}
    </li>
  );
}

function Refusal({ a }: { a: Answer }) {
  return (
    <div className="rounded-md border border-candid-edge bg-candid-wash px-4 py-3 text-candid">
      <p className="font-serif text-[1.05rem] font-medium">{a.answer}</p>
      <p className="mt-1.5 text-sm leading-relaxed">
        Nothing in your documents was close enough to answer this, so DocChat isn't guessing. You could rephrase using words the
        document would use, ask about one document, or check that the file with this information is uploaded.
      </p>
    </div>
  );
}

function Thinking() {
  return (
    <div role="status" className="rounded-md border border-rule bg-sheet px-4 py-3">
      <p className="text-sm text-ink-soft">Searching your documents…</p>
      <div className="mt-2.5 space-y-2" aria-hidden="true">
        {["w-11/12", "w-4/5", "w-2/3"].map((w) => (
          <div key={w} className={`relative h-2.5 overflow-hidden rounded-sm bg-rule/70 ${w}`}>
            <div className="scan absolute inset-y-0 w-1/3 bg-marker/80" />
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Chat({ docs, request, onAsk }: { docs: Doc[]; request: AskRequest | null; onAsk: (q: string, id: number | null) => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [q, setQ] = useState("");
  const [scope, setScope] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const busyRef = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    api<{ turns: Turn[] }>("/chat/history").then(
      (r) => setRows(r.turns.map((t) => ({ key: `h${t.id}`, id: t.id, question: t.question, answer: t.answer, documentId: t.documentId }))),
      () => {},
    );
  }, []);
  // history entries that quoted a deleted or replaced document are removed on the server; refresh when docs change
  useEffect(() => {
    if (scope !== null && !docs.some((d) => d.id === scope)) setScope(null);
    api<{ turns: Turn[] }>("/chat/history").then((r) => {
      const keep = new Set(r.turns.map((t) => t.id));
      setRows((rs) => rs.filter((x) => x.id === undefined || keep.has(x.id)));
    }, () => {});
  }, [docs]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [rows]); // block body: newer browsers return a Promise here

  async function send(question: string, documentId: number | null) {
    question = question.trim();
    if (!question || busyRef.current) return; // one question at a time; double submits are ignored
    busyRef.current = true;
    setBusy(true);
    const key = `n${Date.now()}`;
    const previous = [...rows].reverse().find((r) => r.answer)?.question;
    setRows((t) => [...t, { key, question, documentId }]);
    try {
      const answer = await api<Answer>("/chat", { method: "POST", body: JSON.stringify({ question, documentId, previousQuestion: previous }) });
      setRows((t) => t.map((x) => (x.key === key ? { ...x, id: answer.turnId, answer } : x)));
    } catch (err) {
      setRows((t) => t.map((x) => (x.key === key ? { ...x, error: (err as Error).message } : x)));
    }
    busyRef.current = false;
    setBusy(false);
  }

  useEffect(() => {
    if (!request) return;
    setScope(request.documentId);
    send(request.question, request.documentId);
  }, [request]); // eslint-disable-line react-hooks/exhaustive-deps

  async function removeTurn(r: Row) {
    if (r.id !== undefined) await api(`/chat/history/${r.id}`, { method: "DELETE" }).catch(() => {});
    setRows((t) => t.filter((x) => x.key !== r.key));
  }
  async function clearAll() {
    await api("/chat/history", { method: "DELETE" }).catch(() => {});
    setRows([]);
    setClearing(false);
  }
  async function copy(r: Row) {
    try {
      await navigator.clipboard.writeText(answerWithSources(r.question, r.answer!));
      setCopied(r.key);
      setTimeout(() => setCopied(null), 1600);
    } catch { /* clipboard blocked: nothing useful to show */ }
  }
  function submit(e?: React.FormEvent) {
    e?.preventDefault();
    if (busy || !q.trim()) return;
    const v = q;
    setQ("");
    send(v, scope);
  }

  const docName = (id: number | null) => (id === null ? null : docs.find((d) => d.id === id)?.name ?? "a deleted document");
  const starters = docs.flatMap((d) => d.suggestions.slice(0, 2).map((s) => ({ s, d }))).slice(0, 4);

  return (
    <section aria-labelledby="ask-h" className="flex min-h-[70dvh] flex-col rounded-md border border-rule bg-sheet md:min-h-0">
      <div className="flex items-center justify-between gap-3 border-b border-rule px-4 py-2.5">
        <h2 id="ask-h" className="font-serif text-lg">Ask</h2>
        {rows.length > 0 && (clearing ? (
          <span className="flex items-center gap-2 text-sm">
            <span className="text-ink-soft">Delete all saved answers?</span>
            <button onClick={clearAll} className="font-medium text-danger hover:underline">Delete all</button>
            <button onClick={() => setClearing(false)} className="text-ink-soft hover:underline">Cancel</button>
          </span>
        ) : (
          <button onClick={() => setClearing(true)} className="text-sm text-ink-soft hover:text-danger">Clear history</button>
        ))}
      </div>

      <div className="flex-1 space-y-8 overflow-y-auto px-4 py-5 sm:px-6" aria-live="polite" aria-busy={busy}>
        {rows.length === 0 && (
          <div className="mx-auto max-w-lg py-6">
            {docs.length === 0 ? (
              <>
                <p className="font-serif text-xl">Answers appear here, with their sources.</p>
                <p className="mt-2 text-sm leading-relaxed text-ink-soft">Add a document first. An answer looks like this:</p>
                <div aria-hidden="true" className="relative mt-4 rounded-md border border-rule bg-paper p-4 pt-6">
                  <span className="absolute left-3 top-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-faint">Example</span>
                  <p className="font-serif leading-relaxed">
                    Refunds are issued within 14 days of the return being received.
                    <span className="mx-px inline-grid h-[1.15rem] min-w-[1.15rem] -translate-y-[0.35em] place-items-center rounded-sm bg-verdigris-wash px-1 font-sans text-[11px] font-semibold text-verdigris-deep">1</span>
                  </p>
                  <div className="mt-3 rounded-md border border-rule bg-sheet p-2.5 text-sm">
                    <p><span className="font-medium">returns-policy.pdf</span> <span className="font-mono text-xs text-ink-soft">v1 · page 3</span></p>
                    <p className="mt-1.5 border-l-2 border-marker-edge pl-2.5 font-serif"><span className="marked">“…refunds are issued within 14 days of the return being received…”</span></p>
                  </div>
                </div>
                <p className="mt-3 text-sm text-ink-soft">If the answer isn't in your documents, DocChat says so rather than guessing.</p>
              </>
            ) : (
              <>
                <p className="font-serif text-xl">What do you want to know?</p>
                <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                  Ask in your own words. Answers come only from your documents and quote the passage they used.
                </p>
                {starters.length > 0 && (
                  <>
                    <h3 className="mt-5 text-xs font-semibold uppercase tracking-wider text-ink-soft">Try one of these</h3>
                    <ul className="mt-2 space-y-2">
                      {starters.map(({ s, d }) => (
                        <li key={`${d.id}-${s}`}>
                          <button onClick={() => onAsk(s, d.id)} disabled={busy}
                            className="group w-full rounded-md border border-rule px-3 py-2.5 text-left transition-colors hover:border-verdigris hover:bg-verdigris-wash disabled:cursor-not-allowed">
                            <span className="block font-serif text-ink">{s}</span>
                            <span className="mt-0.5 block truncate text-xs text-ink-soft">in {d.name}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </>
            )}
          </div>
        )}

        {rows.map((t) => (
          <article key={t.key} className="rise mx-auto max-w-3xl" aria-label={`Question: ${t.question}`}>
            <div className="flex items-baseline gap-3">
              <span aria-hidden="true" className="font-mono text-xs font-semibold text-ink-faint">Q</span>
              <div className="min-w-0">
                <h3 className="font-medium leading-snug break-words">{t.question}</h3>
                {t.documentId !== null && <p className="mt-0.5 text-xs text-ink-soft">asked of {docName(t.documentId)}</p>}
              </div>
            </div>
            <div className="mt-3 border-l border-rule pl-[1.35rem] sm:ml-[0.3rem]">
              {!t.answer && !t.error && <Thinking />}
              {t.error && <p role="alert" className="rounded-md bg-danger-wash px-3 py-2 text-sm text-danger">That question didn't go through: {t.error}</p>}
              {t.answer && (
                <div className="space-y-3">
                  {t.answer.found ? <AnswerText text={t.answer.answer} rowKey={t.key} count={t.answer.citations.length} /> : <Refusal a={t.answer} />}
                  {t.answer.note && <p className="rounded-md bg-candid-wash px-3 py-2 text-sm text-candid">{t.answer.note}</p>}
                  {t.answer.found && t.answer.citations.length > 0 && (
                    <div>
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-soft">
                        Sources <span className="font-normal normal-case tracking-normal">· {t.answer.mode === "ollama" ? "written by a local model from these passages only" : "sentences quoted directly from your documents"}</span>
                      </h4>
                      <ol className="mt-2 space-y-2">{t.answer.citations.map((c, i) => <CitationCard key={i} n={i + 1} c={c} rowKey={t.key} />)}</ol>
                    </div>
                  )}
                  <div className="flex gap-4 text-sm">
                    {t.answer.found && (
                      <button onClick={() => copy(t)} className="text-ink-soft hover:text-verdigris">
                        <span aria-live="polite">{copied === t.key ? "Copied with sources" : "Copy with sources"}</span>
                      </button>
                    )}
                    <button onClick={() => removeTurn(t)} aria-label={`Delete this answer: ${t.question}`} className="text-ink-soft hover:text-danger">Delete</button>
                  </div>
                </div>
              )}
            </div>
          </article>
        ))}
        <div ref={end} />
      </div>

      <form onSubmit={submit} className="border-t border-rule bg-paper/60 p-3 sm:p-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <label className="flex shrink-0 flex-col text-xs font-medium text-ink-soft sm:w-48">
            Search in
            <select value={scope ?? ""} onChange={(e) => setScope(e.target.value ? Number(e.target.value) : null)}
              className="mt-1 w-full truncate rounded-md border border-rule-strong bg-sheet px-2 py-2 text-sm text-ink">
              <option value="">All documents</option>
              {docs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </label>
          <label className="flex min-w-0 flex-1 flex-col text-xs font-medium text-ink-soft">
            Your question
            <textarea ref={inputRef} value={q} rows={1} maxLength={2000} onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}
              placeholder={docs.length ? "e.g. What is the notice period?" : "Add a document first"}
              className="mt-1 max-h-40 min-h-[2.6rem] w-full resize-none rounded-md border border-rule-strong bg-sheet px-3 py-2 text-base text-ink placeholder:text-ink-faint [field-sizing:content] focus:border-verdigris focus:outline-none focus:ring-2 focus:ring-verdigris/30" />
          </label>
          <button disabled={busy || !q.trim()}
            className="h-[2.6rem] rounded-md bg-verdigris px-5 font-medium text-white transition-colors hover:bg-verdigris-deep disabled:cursor-not-allowed disabled:bg-rule-strong disabled:text-ink">
            {busy ? "Searching…" : "Ask"}
          </button>
        </div>
        <p className="mt-1.5 hidden text-xs text-ink-faint sm:block">Enter to ask · Shift+Enter for a new line</p>
      </form>
    </section>
  );
}
