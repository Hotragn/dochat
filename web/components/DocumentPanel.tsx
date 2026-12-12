"use client";
import { useEffect, useRef, useState } from "react";
import { api, type Doc, type Sample, type UploadResult } from "@/lib/api";

const fmtSize = (b: number) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const fmtDate = (s: string) => new Date(s.replace(" ", "T") + "Z").toLocaleDateString();
const unit = (d: Doc) => (d.kind === "pdf" ? (d.page_count === 1 ? "page" : "pages") : d.page_count === 1 ? "section" : "sections");
const ACCEPT = "application/pdf,.pdf,text/plain,.txt,text/markdown,.md,.markdown";

export default function DocumentPanel({ docs, reload, onAsk }: { docs: Doc[]; reload: () => Promise<void>; onAsk: (question: string, documentId: number | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [drag, setDrag] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [samples, setSamples] = useState<Sample[]>([]);

  useEffect(() => { api<{ samples: Sample[] }>("/samples").then((r) => setSamples(r.samples), () => {}); }, []);

  const report = (name: string, r: UploadResult) => {
    const what = `${r.document.page_count} ${unit(r.document)}`;
    const text = r.unchanged
      ? `“${name}” is identical to the version you already have (v${r.document.version}); nothing changed.`
      : r.replaced
        ? `Replaced “${name}”. Now version ${r.document.version}; answers use only this version.`
        : `Added “${name}” (${what}).`;
    setMsg({ ok: true, text: r.warning ? `${text} ${r.warning}` : text });
    if (!r.unchanged) setOpen(r.document.id);
  };

  async function uploadFiles(files: FileList | File[]) {
    setMsg(null);
    for (const f of Array.from(files)) {
      setBusy(`Reading “${f.name}”…`);
      try {
        const fd = new FormData();
        fd.append("file", f);
        report(f.name, await api<UploadResult>("/documents", { method: "POST", body: fd }));
      } catch (e) {
        setMsg({ ok: false, text: `${f.name}: ${(e as Error).message}` });
      }
    }
    await reload();
    setBusy(null);
    if (input.current) input.current.value = "";
  }

  async function addSample(s: Sample) {
    setBusy(`Adding “${s.title}”…`);
    setMsg(null);
    try {
      report(s.name, await api<UploadResult>("/documents/sample", { method: "POST", body: JSON.stringify({ name: s.name }) }));
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
    await reload();
    setBusy(null);
  }

  async function remove(d: Doc) {
    if (!confirm(`Permanently delete “${d.name}”? Its text, its file and any saved answers that quote it are removed and cannot be recovered.`)) return;
    try {
      await api(`/documents/${d.id}`, { method: "DELETE" });
      setMsg({ ok: true, text: `Deleted “${d.name}” and the saved answers that quoted it.` });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
    await reload();
  }

  const unused = samples.filter((s) => !docs.some((d) => d.name === s.name));

  return (
    <section aria-label="Documents" className="flex flex-col gap-3 min-h-0">
      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files.length) uploadFiles(e.dataTransfer.files); }}
        className={`rounded-xl border-2 border-dashed p-4 text-center text-sm transition ${drag ? "border-indigo-500 bg-indigo-50" : "border-slate-300 bg-white"}`}
      >
        <input ref={input} type="file" accept={ACCEPT} multiple hidden onChange={(e) => e.target.files && uploadFiles(e.target.files)} />
        <button onClick={() => input.current?.click()} disabled={!!busy}
          className="rounded-lg bg-indigo-600 text-white px-3 py-1.5 font-medium hover:bg-indigo-700 disabled:opacity-60">
          {busy ? "Processing…" : "Upload a document"}
        </button>
        <p className="mt-2 text-slate-600">PDF, .txt or .md. Drop files here. Uploading a file with the same name replaces the old version.</p>
      </div>
      {busy && <p role="status" className="text-sm text-slate-600">{busy} Long PDFs can take a minute.</p>}
      {msg && <p role="status" className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-700"}`}>{msg.text}</p>}

      <ul className="flex-1 overflow-y-auto space-y-2">
        {docs.length === 0 && <li className="text-sm text-slate-600 px-1">No documents yet. Upload one, or try a sample below.</li>}
        {docs.map((d) => (
          <li key={d.id} className="bg-white border border-slate-200 rounded-lg p-3">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-sm truncate" title={d.name}>{d.name}</p>
                <p className="text-xs text-slate-600 mt-0.5">
                  <span className="inline-block rounded-full bg-indigo-100 text-indigo-800 px-2 py-0.5 font-semibold mr-1.5">v{d.version}</span>
                  {d.page_count} {unit(d)} · {fmtSize(d.size_bytes)} · {fmtDate(d.updated_at)}
                </p>
              </div>
              <button onClick={() => setOpen(open === d.id ? null : d.id)} aria-expanded={open === d.id} className="text-xs text-indigo-700 hover:underline px-1.5 py-1">
                {open === d.id ? "Hide" : "Overview"}
              </button>
              <button onClick={() => remove(d)} aria-label={`Delete ${d.name}`} className="text-xs text-slate-600 hover:text-red-700 px-1.5 py-1">Delete</button>
            </div>
            {open === d.id && (
              <div className="mt-2 border-t border-slate-100 pt-2 text-xs text-slate-700 space-y-2">
                <p>{d.page_count} {unit(d)}, {d.chunk_count} searchable passages. Uploaded {fmtDate(d.created_at)}{d.version > 1 ? `, last replaced ${fmtDate(d.updated_at)}` : ""}.</p>
                {d.outline.length > 0 && (
                  <div>
                    <p className="font-semibold text-slate-800">Sections found</p>
                    <p>{d.outline.join(" · ")}</p>
                  </div>
                )}
                <div>
                  <p className="font-semibold text-slate-800">Suggested questions <span className="font-normal text-slate-600">(built from this document’s headings)</span></p>
                  <ul className="mt-1 space-y-1">
                    {d.suggestions.map((s) => (
                      <li key={s}><button onClick={() => onAsk(s, d.id)} className="text-left text-indigo-700 hover:underline">{s}</button></li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>

      {unused.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-white p-3 text-sm">
          <p className="font-semibold text-slate-800">Try a sample document</p>
          <p className="text-xs text-slate-600">Fictional documents made for this app. They are added to your library only.</p>
          <ul className="mt-2 space-y-1.5">
            {unused.map((s) => (
              <li key={s.name}>
                <button onClick={() => addSample(s)} disabled={!!busy} className="text-left text-indigo-700 hover:underline disabled:opacity-60">{s.title}</button>
                <span className="block text-xs text-slate-600">{s.description}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
