"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import Chat, { type AskRequest } from "@/components/Chat";
import DocumentPanel from "@/components/DocumentPanel";
import { api, ApiError, type Doc, type User } from "@/lib/api";

export default function Home() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [request, setRequest] = useState<AskRequest | null>(null);

  const reload = useCallback(async () => {
    const r = await api<{ documents: Doc[] }>("/documents");
    setDocs(r.documents);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const me = await api<{ user: User }>("/auth/me");
        setUser(me.user);
        await reload();
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) router.replace("/login");
      }
    })();
  }, [reload, router]);

  async function logout() {
    await api("/auth/logout", { method: "POST" });
    router.replace("/login");
  }

  if (!user) return <main className="min-h-screen grid place-items-center text-slate-500">Loading…</main>;

  return (
    <div className="h-screen flex flex-col">
      <header className="flex items-center justify-between px-4 py-3 bg-white border-b border-slate-200">
        <h1 className="font-semibold">Chat with your documents</h1>
        <div className="flex items-center gap-3 text-sm text-slate-600">
          <span className="hidden sm:inline">{user.email}</span>
          <button onClick={logout} className="rounded-lg border border-slate-300 px-3 py-1 hover:bg-slate-100">Log out</button>
        </div>
      </header>
      <main className="flex-1 min-h-0 grid gap-4 p-4 md:grid-cols-[320px_1fr]">
        <DocumentPanel docs={docs} reload={reload} onAsk={(question, documentId) => setRequest({ question, documentId, nonce: Date.now() })} />
        <Chat docs={docs} request={request} />
      </main>
    </div>
  );
}
