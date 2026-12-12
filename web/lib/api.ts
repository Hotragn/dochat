export interface User { id: number; email: string }
export interface Doc {
  id: number; name: string; kind: "pdf" | "text" | "markdown"; version: number; page_count: number; chunk_count: number;
  size_bytes: number; created_at: string; updated_at: string;
  /** Section headings found in the document, in reading order. */
  outline: string[];
  /** Starter questions derived from the document's own headings (suggestions, not facts). */
  suggestions: string[];
}
export interface UploadResult { document: Doc; replaced: boolean; unchanged: boolean; warning?: string }
export interface Citation {
  documentId: number; document: string; version: number; page: number;
  /** "page 3" for PDFs, "Refunds, lines 12-30" for text and Markdown files. */
  location: string;
  passage: string; score: number;
}
export interface Answer {
  answer: string; found: boolean; mode: "ollama" | "extractive" | "refusal"; citations: Citation[]; note?: string; turnId?: number;
}
export interface Turn { id: number; question: string; answer: Answer; documentId: number | null; created_at: string }
export interface Sample { name: string; title: string; description: string; questions: string[] }

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const isForm = init.body instanceof FormData;
  const res = await fetch(`/api${path}`, {
    credentials: "same-origin",
    ...init,
    headers: { ...(init.body && !isForm ? { "content-type": "application/json" } : {}), ...init.headers },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data?.error || `Request failed (${res.status})`, res.status);
  return data as T;
}

/** "page 3" / "Refunds, lines 12-30" with the version, for one-glance verification. */
export const where = (c: Citation) => `v${c.version} · ${c.location || `page ${c.page}`}`;

/** Plain-text answer with numbered sources, for the clipboard. */
export function answerWithSources(question: string, a: Answer): string {
  const src = a.citations.map((c, i) => `[${i + 1}] ${c.document} (${where(c)})\n"${c.passage.replace(/\s+/g, " ").trim()}"`).join("\n\n");
  return `Q: ${question}\n\n${a.answer}${a.note ? `\n\nNote: ${a.note}` : ""}${src ? `\n\nSources:\n${src}` : ""}\n`;
}

/**
 * Multipart upload with byte-level progress. fetch() cannot report upload progress, so this
 * uses XHR; errors and the response shape are identical to api().
 */
export function uploadWithProgress<T>(path: string, body: FormData, onProgress: (fraction: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api${path}`);
    xhr.withCredentials = true;
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    xhr.upload.onload = () => onProgress(1);
    xhr.onerror = () => reject(new ApiError("Could not reach DocChat. Check your connection and try again.", 0));
    xhr.onload = () => {
      let data: { error?: string } = {};
      try { data = JSON.parse(xhr.responseText); } catch { /* non-JSON error page */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data as T);
      else reject(new ApiError(data?.error || `Upload failed (${xhr.status})`, xhr.status));
    };
    xhr.send(body);
  });
}
