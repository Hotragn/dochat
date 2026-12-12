export interface User { id: number; email: string }
export interface Doc {
  id: number; name: string; version: number; page_count: number; chunk_count: number;
  size_bytes: number; created_at: string; updated_at: string;
}
export interface Citation { documentId: number; document: string; version: number; page: number; passage: string; score: number }
export interface Answer {
  answer: string; found: boolean; mode: "llm" | "extractive" | "refusal"; citations: Citation[]; note?: string;
}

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
