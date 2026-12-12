"use client";
import { useRef, useState } from "react";
import { api, type Doc } from "@/lib/api";

const fmtSize = (b: number) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export default function DocumentPanel({ docs, reload }: { docs: Doc[]; reload: () => Promise<void> }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [drag, setDrag] = useState(false);

  async function uploadFiles(files: FileList | File[]) {
    setBusy(true);
    setMsg(null);
    for (const f of Array.from(files)) {
      try {
        const fd = new FormData();
        fd.append("file", f);
        const r = await api<{ document: Doc; replaced: boolean }>("/documents", { method: "POST", body: fd });
        setMsg({ ok: true, text: r.replaced ? `Replaced “${f.name}” → now version ${r.document.version}.` : `Added “${f.name}” (${r.document.page_count} pages).` });
      } catch (e) {
        setMsg({ ok: false, text: `${f.name}: ${(e as Error).message}` });
      }
    }
    await reload();
    setBusy(false);
    if (input.current) input.current.value = "";
  }

  async function remove(d: Doc) {
    if (!confirm(`Permanently delete “${d.name}”? Its text and file are removed and cannot be recovered.`)) return;
    try {
      await api(`/documents/${d.id}`, { method: "DELETE" });
      setMsg({ ok: true, text: `Deleted “${d.name}”.` });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
    await reload();
  }

  return (
    <section aria-label="Documents" className="flex flex-col gap-3 min-h-0">
      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer.files.length) uploadFiles(e.dataTransfer.files); }}
        className={`rounded-xl border-2 border-dashed p-4 text-center text-sm transition ${drag ? "border-indigo-500 bg-indigo-50" : "border-slate-300 bg-white"}`}
      >
        <input ref={input} type="file" accept="application/pdf,.pdf" multiple hidden onChange={(e) => e.target.files && uploadFiles(e.target.files)} />
        <button onClick={() => input.current?.click()} disabled={busy}
          className="rounded-lg bg-indigo-600 text-white px-3 py-1.5 font-medium hover:bg-indigo-700 disabled:opacity-60">
          {busy ? "Processing…" : "Upload PDF"}
        </button>
        <p className="mt-2 text-slate-500">or drop files here. Re-uploading a file with the same name replaces it.</p>
      </div>
      {msg && <p role="status" className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-600"}`}>{msg.text}</p>}
      <ul className="flex-1 overflow-y-auto space-y-2">
        {docs.length === 0 && <li className="text-sm text-slate-500 px-1">No documents yet. Upload a PDF to get started.</li>}
        {docs.map((d) => (
          <li key={d.id} className="bg-white border border-slate-200 rounded-lg p-3 flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <p className="font-medium text-sm truncate" title={d.name}>{d.name}</p>
              <p className="text-xs text-slate-500 mt-0.5">
                <span className="inline-block rounded-full bg-indigo-100 text-indigo-700 px-2 py-0.5 font-semibold mr-1.5">v{d.version}</span>
                {d.page_count} {d.page_count === 1 ? "page" : "pages"} · {fmtSize(d.size_bytes)} · {new Date(d.updated_at.replace(" ", "T") + "Z").toLocaleDateString()}
              </p>
            </div>
            <button onClick={() => remove(d)} aria-label={`Delete ${d.name}`} className="text-xs text-slate-500 hover:text-red-600 px-1.5 py-1">Delete</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
