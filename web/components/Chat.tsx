"use client";
import { useEffect, useRef, useState } from "react";
import { api, answerWithSources, where, type Answer, type Citation, type Doc, type Turn } from "@/lib/api";

type Row = { key: string; id?: number; question: string; answer?: Answer; error?: string; documentId: number | null };

function CitationCard({ n, c }: { n: number; c: Citation }) {
  const [open, setOpen] = useState(false);
  const long = c.passage.length > 280;
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="grid place-items-center h-5 w-5 rounded bg-indigo-600 text-white text-xs font-semibold">{n}</span>
        <span className="font-medium">{c.document}</span>
        <span className="text-xs text-slate-600">{where(c)}</span>
      </div>
      <blockquote className="mt-2 border-l-2 border-indigo-300 pl-3 text-slate-800 whitespace-pre-wrap">
        {open || !long ? c.passage : c.passage.slice(0, 280) + "…"}
      </blockquote>
      {long && <button onClick={() => setOpen(!open)} className="mt-1 text-xs text-indigo-700 hover:underline">{open ? "Show less" : "Show full passage"}</button>}
    </div>
  );
}

export interface AskRequest { question: string; documentId: number | null; nonce: number }

export default function Chat({ docs, request }: { docs: Doc[]; request: AskRequest | null }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [q, setQ] = useState("");
  const [scope, setScope] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const busyRef = useRef(false);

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
  useEffect(() => end.current?.scrollIntoView({ behavior: "smooth", block: "end" }), [rows]);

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
    if (!confirm("Delete your whole question history? This cannot be undone.")) return;
    await api("/chat/history", { method: "DELETE" });
    setRows([]);
  }
  async function copy(r: Row) {
    await navigator.clipboard.writeText(answerWithSources(r.question, r.answer!));
    setCopied(r.key);
    setTimeout(() => setCopied(null), 1500);
  }

  const docName = (id: number | null) => (id === null ? null : docs.find((d) => d.id === id)?.name ?? "a deleted document");
  const hasDocs = docs.length > 0;

  return (
    <section aria-label="Chat" className="flex flex-col min-h-0 h-full bg-white border border-slate-200 rounded-xl">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-2 text-xs text-slate-600">
        <span>Answers come only from your documents and always show the passage they came from.</span>
        {rows.length > 0 && <button onClick={clearAll} className="shrink-0 hover:text-red-700">Clear history</button>}
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-6">
        {rows.length === 0 && (
          <div className="h-full grid place-items-center text-center text-slate-600 text-sm">
            <div>
              <p className="text-base font-medium text-slate-800">Ask anything about your documents</p>
              <p className="mt-1">{hasDocs ? "Open a document’s Overview for suggested questions, or type your own." : "Upload a document or try a sample on the left first."}</p>
            </div>
          </div>
        )}
        {rows.map((t) => (
          <div key={t.key} className="space-y-3">
            <div className="ml-auto max-w-[85%] w-fit">
              <p className="rounded-2xl rounded-br-sm bg-indigo-600 text-white px-4 py-2 text-sm">{t.question}</p>
              {t.documentId !== null && <p className="mt-1 text-right text-xs text-slate-600">asked of {docName(t.documentId)}</p>}
            </div>
            {!t.answer && !t.error && <p className="text-sm text-slate-600">Searching your documents…</p>}
            {t.error && <p role="alert" className="text-sm text-red-700">{t.error}</p>}
            {t.answer && (
              <div className="max-w-[95%] space-y-3">
                <div className={`rounded-2xl rounded-bl-sm px-4 py-3 text-sm whitespace-pre-wrap ${t.answer.found ? "bg-slate-100 text-slate-900" : "bg-amber-50 border border-amber-200 text-amber-900"}`}>
                  {t.answer.answer}
                </div>
                {t.answer.note && <p className="text-xs text-amber-800">{t.answer.note}</p>}
                {t.answer.found && (
                  <>
                    <p className="text-xs text-slate-600">
                      Sources · {t.answer.mode === "ollama" ? "answer written by a local model from these passages only" : "sentences taken directly from your documents"}
                    </p>
                    <div className="grid gap-2">{t.answer.citations.map((c, i) => <CitationCard key={i} n={i + 1} c={c} />)}</div>
                  </>
                )}
                <div className="flex gap-3 text-xs text-slate-600">
                  {t.answer.found && <button onClick={() => copy(t)} className="hover:text-indigo-700">{copied === t.key ? "Copied" : "Copy answer with sources"}</button>}
                  <button onClick={() => removeTurn(t)} className="hover:text-red-700">Delete</button>
                </div>
              </div>
            )}
          </div>
        ))}
        <div ref={end} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); const v = q; setQ(""); send(v, scope); }} className="border-t border-slate-200 p-3 flex flex-col sm:flex-row gap-2">
        <label className="sr-only" htmlFor="scope">Search in</label>
        <select id="scope" value={scope ?? ""} onChange={(e) => setScope(e.target.value ? Number(e.target.value) : null)}
          className="rounded-lg border border-slate-300 px-2 py-2 text-sm sm:max-w-[200px]">
          <option value="">All documents</option>
          {docs.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={2000} placeholder="Ask a question about your documents…" aria-label="Question"
          className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
        <button disabled={busy || !q.trim()} className="rounded-lg bg-indigo-600 text-white px-4 py-2 text-sm font-medium hover:bg-indigo-700 disabled:opacity-50">Ask</button>
      </form>
    </section>
  );
}
