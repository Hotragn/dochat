"use client";
import { useEffect, useRef, useState } from "react";
import { api, type Answer, type Citation } from "@/lib/api";

type Turn = { id: number; question: string; answer?: Answer; error?: string };

function CitationCard({ n, c }: { n: number; c: Citation }) {
  const [open, setOpen] = useState(false);
  const long = c.passage.length > 280;
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="grid place-items-center h-5 w-5 rounded bg-indigo-600 text-white text-xs font-semibold">{n}</span>
        <span className="font-medium">{c.document}</span>
        <span className="text-xs text-slate-500">v{c.version} · page {c.page}</span>
      </div>
      <blockquote className="mt-2 border-l-2 border-indigo-300 pl-3 text-slate-700 whitespace-pre-wrap">
        {open || !long ? c.passage : c.passage.slice(0, 280) + "…"}
      </blockquote>
      {long && <button onClick={() => setOpen(!open)} className="mt-1 text-xs text-indigo-600 hover:underline">{open ? "Show less" : "Show full passage"}</button>}
    </div>
  );
}

export default function Chat({ hasDocs }: { hasDocs: boolean }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => end.current?.scrollIntoView({ behavior: "smooth", block: "end" }), [turns]);

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    const question = q.trim();
    if (!question || busy) return;
    const id = Date.now();
    setQ("");
    setBusy(true);
    setTurns((t) => [...t, { id, question }]);
    try {
      const answer = await api<Answer>("/chat", { method: "POST", body: JSON.stringify({ question }) });
      setTurns((t) => t.map((x) => (x.id === id ? { ...x, answer } : x)));
    } catch (err) {
      setTurns((t) => t.map((x) => (x.id === id ? { ...x, error: (err as Error).message } : x)));
    }
    setBusy(false);
  }

  return (
    <section aria-label="Chat" className="flex flex-col min-h-0 h-full bg-white border border-slate-200 rounded-xl">
      <div className="flex-1 overflow-y-auto p-4 space-y-6">
        {turns.length === 0 && (
          <div className="h-full grid place-items-center text-center text-slate-500 text-sm">
            <div>
              <p className="text-base font-medium text-slate-700">Ask anything about your documents</p>
              <p className="mt-1">{hasDocs ? "Answers come only from your uploads and always cite the page." : "Upload a PDF on the left first."}</p>
            </div>
          </div>
        )}
        {turns.map((t) => (
          <div key={t.id} className="space-y-3">
            <p className="ml-auto max-w-[85%] w-fit rounded-2xl rounded-br-sm bg-indigo-600 text-white px-4 py-2 text-sm">{t.question}</p>
            {!t.answer && !t.error && <p className="text-sm text-slate-500">Searching your documents…</p>}
            {t.error && <p role="alert" className="text-sm text-red-600">{t.error}</p>}
            {t.answer && (
              <div className="max-w-[95%] space-y-3">
                <div className={`rounded-2xl rounded-bl-sm px-4 py-3 text-sm whitespace-pre-wrap ${t.answer.found ? "bg-slate-100" : "bg-amber-50 border border-amber-200 text-amber-900"}`}>
                  {t.answer.answer}
                </div>
                {t.answer.note && <p className="text-xs text-amber-700">{t.answer.note}</p>}
                {t.answer.found && (
                  <>
                    <p className="text-xs text-slate-500">
                      Sources · {t.answer.mode === "llm" ? "answer written by a language model from these passages" : "excerpts taken directly from your documents"}
                    </p>
                    <div className="grid gap-2">{t.answer.citations.map((c, i) => <CitationCard key={i} n={i + 1} c={c} />)}</div>
                  </>
                )}
              </div>
            )}
          </div>
        ))}
        <div ref={end} />
      </div>
      <form onSubmit={ask} className="border-t border-slate-200 p-3 flex gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={2000} placeholder="Ask a question about your documents…" aria-label="Question"
          className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
        <button disabled={busy || !q.trim()} className="rounded-lg bg-indigo-600 text-white px-4 text-sm font-medium hover:bg-indigo-700 disabled:opacity-50">Ask</button>
      </form>
    </section>
  );
}
