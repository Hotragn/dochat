"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import Chat, { type AskRequest } from "@/components/Chat";
import DocumentPanel from "@/components/DocumentPanel";
import { Mark, Wordmark } from "@/components/Logo";
import { api, ApiError, type Doc, type User } from "@/lib/api";

export default function Home() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [request, setRequest] = useState<AskRequest | null>(null);
  const [failed, setFailed] = useState(false);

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
        if (e instanceof ApiError && e.status === 401) router.replace("/signup");
        else setFailed(true);
      }
    })();
  }, [reload, router]);

  async function logout() {
    await api("/auth/logout", { method: "POST" }).catch(() => {});
    router.replace("/login");
  }

  if (!user || !docs) {
    return (
      <main id="main" className="grid min-h-dvh place-items-center px-6 text-center">
        <div>
          <Mark className="mx-auto h-10 w-10" />
          <p role="status" className="mt-4 text-ink-soft">
            {failed ? "DocChat's server isn't answering. Make sure it is running, then reload this page." : "Opening your library…"}
          </p>
        </div>
      </main>
    );
  }

  const ask = (question: string, documentId: number | null) => setRequest({ question, documentId, nonce: Date.now() });

  return (
    <div className="flex min-h-dvh flex-col md:h-dvh">
      <header className="flex items-center justify-between gap-3 border-b border-rule bg-paper/95 px-4 py-3 sm:px-6">
        <Wordmark />
        <div className="flex min-w-0 items-center gap-3 text-sm text-ink-soft">
          <span className="hidden truncate sm:inline" title={user.email}>{user.email}</span>
          <button onClick={logout} className="rounded-md border border-rule-strong bg-sheet px-3 py-1.5 text-ink transition-colors hover:border-ink-faint">Log out</button>
        </div>
      </header>
      <main id="main" className="grid flex-1 gap-4 p-3 sm:p-4 md:min-h-0 md:grid-cols-[minmax(300px,360px)_1fr] lg:gap-5 lg:p-5">
        <DocumentPanel docs={docs} reload={reload} onAsk={ask} />
        <Chat docs={docs} request={request} onAsk={ask} />
      </main>
    </div>
  );
}
