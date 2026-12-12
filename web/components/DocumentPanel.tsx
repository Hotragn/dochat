"use client";
import { useEffect, useRef, useState } from "react";
import { api, uploadWithProgress, type Doc, type Sample, type UploadResult } from "@/lib/api";

const MAX_UPLOAD_MB = Number(process.env.NEXT_PUBLIC_MAX_UPLOAD_MB) || 25;
const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
const fmtSize = (b: number) => (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const fmtDate = (s: string) => new Date(s.replace(" ", "T") + "Z").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const unit = (d: Doc) => (d.kind === "pdf" ? (d.page_count === 1 ? "page" : "pages") : d.page_count === 1 ? "section" : "sections");
const KIND = { pdf: "PDF", text: "TXT", markdown: "MD" } as const;
const ACCEPT = "application/pdf,.pdf,text/plain,.txt,text/markdown,.md,.markdown";

type Busy = { label: string; progress: number | null } | null;
type Msg = { ok: boolean; text: string } | null;

function VersionBadge({ d }: { d: Doc }) {
  const label = d.version === 1 ? "Version 1, the original upload" : `Version ${d.version}, replaced ${d.version - 1} time${d.version > 2 ? "s" : ""}; older versions are gone`;
  return (
    <span title={label} aria-label={label}
      className={`inline-flex items-center rounded px-1.5 py-px font-mono text-[11px] font-semibold ${d.version > 1 ? "bg-verdigris text-white" : "bg-verdigris-wash text-verdigris-deep"}`}>
      v{d.version}
    </span>
  );
}

function DocItem({ d, open, onToggle, onAsk, onDeleted }: {
  d: Doc; open: boolean; onToggle: () => void; onAsk: (q: string, id: number | null) => void; onDeleted: (d: Doc, error?: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (confirming) cancelRef.current?.focus(); }, [confirming]);

  async function remove() {
    setDeleting(true);
    try {
      await api(`/documents/${d.id}`, { method: "DELETE" });
      onDeleted(d);
    } catch (e) {
      setDeleting(false);
      setConfirming(false);
      onDeleted(d, (e as Error).message);
    }
  }

  return (
    <li className="rise rounded-md border border-rule bg-sheet">
      <div className="flex items-start gap-3 p-3">
        <span aria-hidden="true" className="mt-0.5 w-9 shrink-0 rounded-sm border border-rule-strong py-1 text-center font-mono text-[10px] font-semibold text-ink-soft">{KIND[d.kind] ?? "DOC"}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium leading-snug" title={d.name}>{d.name}</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-soft">
            <VersionBadge d={d} />
            <span>{d.page_count} {unit(d)}</span>
            <span aria-hidden="true">·</span>
            <span>{fmtSize(d.size_bytes)}</span>
            <span aria-hidden="true">·</span>
            <span>{d.version > 1 ? "replaced" : "added"} {fmtDate(d.updated_at)}</span>
          </p>
        </div>
      </div>

      {confirming ? (
        <div role="group" aria-label={`Confirm deleting ${d.name}`} className="border-t border-rule bg-danger-wash px-3 py-2.5 text-sm">
          <p className="text-danger">Delete permanently? The file, its text and any saved answers that quote it are removed. This can't be undone.</p>
          <div className="mt-2 flex gap-2">
            <button onClick={remove} disabled={deleting} className="rounded-md bg-danger px-3 py-1.5 font-medium text-white hover:brightness-95 disabled:cursor-not-allowed disabled:bg-ink-faint">
              {deleting ? "Deleting…" : "Delete"}
            </button>
            <button ref={cancelRef} onClick={() => setConfirming(false)} disabled={deleting} className="rounded-md border border-rule-strong bg-sheet px-3 py-1.5 text-ink">Keep it</button>
          </div>
        </div>
      ) : (
        <div className="flex border-t border-rule text-sm">
          <button onClick={onToggle} aria-expanded={open} aria-controls={`ov-${d.id}`}
            className="flex-1 px-3 py-2 text-left font-medium text-verdigris hover:bg-verdigris-wash">
            {open ? "Hide overview" : "Overview & questions"}
          </button>
          <button onClick={() => setConfirming(true)} aria-label={`Delete ${d.name}`} className="border-l border-rule px-3 py-2 text-ink-soft hover:bg-danger-wash hover:text-danger">
            Delete
          </button>
        </div>
      )}

      {open && !confirming && (
        <div id={`ov-${d.id}`} className="rise space-y-3 border-t border-rule px-3 py-3 text-sm">
          <p className="text-ink-soft">
            {d.page_count} {unit(d)}, {d.chunk_count} searchable passages. First uploaded {fmtDate(d.created_at)}.
          </p>
          {d.outline.length > 0 && (
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-soft">What's inside</h4>
              <ul className="mt-1.5 flex flex-wrap gap-1.5">
                {d.outline.slice(0, 14).map((h) => (
                  <li key={h} className="rounded-sm border border-rule bg-paper px-1.5 py-0.5 font-serif text-[13px] text-ink">{h}</li>
                ))}
                {d.outline.length > 14 && <li className="px-1 py-0.5 text-xs text-ink-faint">+{d.outline.length - 14} more</li>}
              </ul>
            </div>
          )}
          {d.suggestions.length > 0 && (
            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-soft">Questions to start with</h4>
              <p className="text-xs text-ink-faint">Suggested from this document's headings. Answers still come only from its text.</p>
              <ul className="mt-1.5 space-y-1">
                {d.suggestions.map((s) => (
                  <li key={s}>
                    <button onClick={() => onAsk(s, d.id)} className="group flex w-full items-baseline gap-2 rounded px-1.5 py-1 text-left text-verdigris-deep hover:bg-verdigris-wash">
                      <span aria-hidden="true" className="text-verdigris transition-transform group-hover:translate-x-0.5">→</span>
                      <span>{s}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function Samples({ samples, busy, add, prominent }: { samples: Sample[]; busy: boolean; add: (s: Sample) => void; prominent: boolean }) {
  return (
    <ul className={prominent ? "space-y-2" : "mt-2 space-y-2"}>
      {samples.map((s) => (
        <li key={s.name} className="flex items-start gap-3 rounded-md border border-rule bg-sheet p-3">
          <div className="min-w-0 flex-1">
            <p className="font-serif font-medium leading-snug">{s.title}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-ink-soft">{s.description}</p>
          </div>
          <button onClick={() => add(s)} disabled={busy} aria-label={`Add sample: ${s.title}`}
            className="shrink-0 rounded-md border border-verdigris px-2.5 py-1 text-sm font-medium text-verdigris hover:bg-verdigris-wash disabled:cursor-not-allowed disabled:border-rule-strong disabled:text-ink-faint">
            Add
          </button>
        </li>
      ))}
    </ul>
  );
}

export default function DocumentPanel({ docs, reload, onAsk }: { docs: Doc[]; reload: () => Promise<void>; onAsk: (question: string, documentId: number | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [drag, setDrag] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [samples, setSamples] = useState<Sample[]>([]);

  useEffect(() => { api<{ samples: Sample[] }>("/samples").then((r) => setSamples(r.samples), () => {}); }, []);

  const report = (name: string, r: UploadResult) => {
    const text = r.unchanged
      ? `“${name}” is identical to the version you already have (v${r.document.version}), so nothing changed.`
      : r.replaced
        ? `Replaced “${name}”. It is now version ${r.document.version}; answers use only this version.`
        : `Added “${name}”: ${r.document.page_count} ${unit(r.document)}. Open its overview for questions to start with.`;
    setMsg({ ok: true, text: r.warning ? `${text} ${r.warning}` : text });
    if (!r.unchanged) setOpen(r.document.id);
  };

  async function uploadFiles(files: FileList | File[]) {
    const list = Array.from(files);
    setMsg(null);
    for (const [i, f] of list.entries()) {
      const of = list.length > 1 ? ` (${i + 1} of ${list.length})` : "";
      if (f.size > MAX_UPLOAD_BYTES) {
        // checked here too: the server would answer 413, but only after the whole file was sent
        setMsg({ ok: false, text: `Couldn't add “${f.name}”. File is too large (limit ${MAX_UPLOAD_MB} MB).` });
        continue;
      }
      setBusy({ label: `Uploading “${f.name}”${of}`, progress: 0 });
      try {
        const fd = new FormData();
        fd.append("file", f);
        const r = await uploadWithProgress<UploadResult>("/documents", fd, (p) =>
          setBusy(p < 1 ? { label: `Uploading “${f.name}”${of}`, progress: p } : { label: `Reading and indexing “${f.name}”${of}. Long PDFs can take a minute.`, progress: null }));
        report(f.name, r);
      } catch (e) {
        setMsg({ ok: false, text: `Couldn't add “${f.name}”. ${(e as Error).message}` });
      }
    }
    await reload().catch(() => {});
    setBusy(null);
    if (input.current) input.current.value = "";
  }

  async function addSample(s: Sample) {
    setBusy({ label: `Adding the sample “${s.title}”`, progress: null });
    setMsg(null);
    try {
      report(s.name, await api<UploadResult>("/documents/sample", { method: "POST", body: JSON.stringify({ name: s.name }) }));
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    }
    await reload().catch(() => {});
    setBusy(null);
  }

  async function onDeleted(d: Doc, error?: string) {
    setMsg(error ? { ok: false, text: `Couldn't delete “${d.name}”. ${error}` } : { ok: true, text: `Deleted “${d.name}”, its text and the saved answers that quoted it.` });
    if (open === d.id) setOpen(null);
    await reload().catch(() => {});
  }

  const unused = samples.filter((s) => !docs.some((d) => d.name === s.name));
  const empty = docs.length === 0;

  return (
    <section aria-labelledby="docs-h" className="flex min-h-0 flex-col gap-3">
      <div className="flex items-baseline justify-between px-0.5">
        <h2 id="docs-h" className="font-serif text-lg">Your documents</h2>
        {!empty && <span className="text-xs text-ink-soft">{docs.length} {docs.length === 1 ? "document" : "documents"}</span>}
      </div>

      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); if (!busy && e.dataTransfer.files.length) uploadFiles(e.dataTransfer.files); }}
        className={`rounded-md border border-dashed px-4 py-4 text-center transition-colors ${drag ? "border-verdigris bg-verdigris-wash" : "border-rule-strong bg-sheet"}`}
      >
        <input ref={input} id="file" type="file" accept={ACCEPT} multiple className="sr-only" tabIndex={-1} aria-hidden="true"
          onChange={(e) => e.target.files?.length && uploadFiles(e.target.files)} />
        <button onClick={() => input.current?.click()} disabled={!!busy}
          className="rounded-md bg-verdigris px-4 py-2 font-medium text-white transition-colors hover:bg-verdigris-deep disabled:cursor-not-allowed disabled:bg-ink-faint">
          {busy ? "Working…" : "Upload a document"}
        </button>
        <p className="mt-2 text-xs leading-relaxed text-ink-soft">
          PDF, .txt or .md, or drop files here. A file with the same name as one you have replaces it.
        </p>
      </div>

      <div aria-live="polite" className="space-y-2 empty:hidden">
        {busy && (
          <div className="rounded-md border border-rule bg-sheet px-3 py-2.5 text-sm">
            <p className="text-ink">{busy.label}{busy.progress !== null ? ` · ${Math.round(busy.progress * 100)}%` : ""}</p>
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-rule" role="progressbar" aria-label="Upload progress"
              aria-valuemin={0} aria-valuemax={100} aria-valuenow={busy.progress === null ? undefined : Math.round(busy.progress * 100)}>
              {busy.progress === null
                ? <div className="scan h-full w-2/5 rounded-full bg-verdigris" />
                : <div className="h-full rounded-full bg-verdigris transition-[width] duration-200" style={{ width: `${busy.progress * 100}%` }} />}
            </div>
          </div>
        )}
        {msg && !busy && (
          <div className={`flex items-start gap-2 rounded-md px-3 py-2.5 text-sm ${msg.ok ? "bg-verdigris-wash text-verdigris-deep" : "bg-danger-wash text-danger"}`}>
            <p className="flex-1" role={msg.ok ? undefined : "alert"}>{msg.text}</p>
            <button onClick={() => setMsg(null)} aria-label="Dismiss message" className="-mr-1 -mt-0.5 px-1 text-base leading-none opacity-80 hover:opacity-100">×</button>
          </div>
        )}
      </div>

      {empty ? (
        <div className="space-y-3 md:min-h-0 md:overflow-y-auto">
          <div className="rounded-md border border-rule bg-sheet p-4 text-sm">
            <p className="font-serif text-base">Nothing here yet</p>
            <ol className="mt-2 space-y-1.5 text-ink-soft">
              <li><span className="font-mono text-xs text-verdigris">1</span>&ensp;Add a sample below, or upload your own file.</li>
              <li><span className="font-mono text-xs text-verdigris">2</span>&ensp;Pick a suggested question, or type your own.</li>
              <li><span className="font-mono text-xs text-verdigris">3</span>&ensp;Check the highlighted passage each answer cites.</li>
            </ol>
          </div>
          {unused.length > 0 && (
            <div>
              <h3 className="px-0.5 text-xs font-semibold uppercase tracking-wider text-ink-soft">Try a sample document</h3>
              <p className="mb-2 px-0.5 text-xs text-ink-faint">Fictional documents written for DocChat, added only to your library.</p>
              <Samples samples={unused} busy={!!busy} add={addSample} prominent />
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3 md:min-h-0 md:flex-1 md:overflow-y-auto md:pr-1">
          <ul className="space-y-2">
            {docs.map((d) => (
              <DocItem key={d.id} d={d} open={open === d.id} onToggle={() => setOpen(open === d.id ? null : d.id)} onAsk={onAsk} onDeleted={onDeleted} />
            ))}
          </ul>
          {unused.length > 0 && (
            <details className="rounded-md border border-rule bg-paper px-3 py-2 text-sm">
              <summary className="cursor-pointer font-medium text-ink-soft">Add a sample document</summary>
              <Samples samples={unused} busy={!!busy} add={addSample} prominent={false} />
            </details>
          )}
        </div>
      )}
    </section>
  );
}
