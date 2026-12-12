"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { Mark, Wordmark } from "@/components/Logo";

const PROMISES: { title: string; body: string }[] = [
  { title: "Every answer shows its source", body: "Each sentence is tied to a numbered citation: document, page, and the exact passage, highlighted." },
  { title: "It says when it doesn't know", body: "If your documents don't cover a question, DocChat tells you so instead of guessing." },
  { title: "Your documents stay yours", body: "Only your account can search, see or delete what you upload. Deleting removes the file and everything taken from it." },
  { title: "Newer versions replace older ones", body: "Upload a file with the same name and answers come only from the new version." },
];

export default function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const signup = mode === "signup";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`/auth/${mode}`, { method: "POST", body: JSON.stringify({ email, password }) });
      router.replace("/");
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const field = "mt-1.5 w-full rounded-md border border-rule-strong bg-sheet px-3 py-2.5 text-base text-ink placeholder:text-ink-faint focus:border-verdigris focus:outline-none focus:ring-2 focus:ring-verdigris/30";

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[1.1fr_1fr] lg:grid-rows-[auto_1fr]">
      <section aria-labelledby="pitch" className="px-6 pt-8 pb-8 sm:px-10 lg:col-start-1 lg:row-start-1 lg:border-r lg:border-rule lg:px-16 lg:pt-14 lg:pb-0">
        <Wordmark />
        <h1 id="pitch" className="mt-10 max-w-xl font-serif text-[2rem] leading-tight tracking-tight sm:text-[2.6rem]">
          Ask your documents. <span className="marked">See the exact passage</span> behind every answer.
        </h1>
        <p className="mt-4 max-w-lg text-ink-soft text-[1.05rem] leading-relaxed">
          Upload contracts, policies, manuals or reports as PDF, text or Markdown, then ask questions in plain language.
        </p>
      </section>

      <main id="main" className="grid place-items-start px-6 pb-10 sm:px-10 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:place-items-center lg:py-14">
        <form onSubmit={submit} className="w-full max-w-sm rounded-lg border border-rule bg-sheet p-6 sm:p-7 shadow-[0_1px_0_var(--color-rule),0_12px_32px_-20px_rgba(29,36,39,0.25)]" noValidate={false}>
          <Mark className="h-8 w-8" />
          <h2 className="mt-3 font-serif text-2xl">{signup ? "Create your account" : "Welcome back"}</h2>
          <p className="mt-1 text-sm text-ink-soft">
            {signup ? "Free, no card. You can try it with a sample document straight away." : "Log in to your documents."}
          </p>
          <div className="mt-6 space-y-4">
            <label className="block text-sm font-medium">
              Email
              <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={field} />
            </label>
            <label className="block text-sm font-medium">
              Password
              <input type="password" required minLength={8} maxLength={72} autoComplete={signup ? "new-password" : "current-password"}
                value={password} onChange={(e) => setPassword(e.target.value)} aria-describedby={signup ? "pw-hint" : undefined} className={field} />
              {signup && <span id="pw-hint" className="mt-1 block text-xs font-normal text-ink-faint">At least 8 characters.</span>}
            </label>
          </div>
          {error && <p role="alert" className="mt-4 rounded-md bg-danger-wash px-3 py-2 text-sm text-danger">{error}</p>}
          <button disabled={busy} className="mt-6 w-full rounded-md bg-verdigris py-2.5 font-medium text-white transition-colors hover:bg-verdigris-deep disabled:cursor-not-allowed disabled:bg-ink-faint">
            {busy ? "One moment…" : signup ? "Create account" : "Log in"}
          </button>
          <p className="mt-5 text-center text-sm text-ink-soft">
            {signup ? "Already have an account? " : "New to DocChat? "}
            <Link className="font-medium text-verdigris underline decoration-verdigris/40 underline-offset-2 hover:decoration-verdigris" href={signup ? "/login" : "/signup"}>
              {signup ? "Log in" : "Create an account"}
            </Link>
          </p>
        </form>
      </main>

      <div className="px-6 pb-14 sm:px-10 lg:col-start-1 lg:row-start-2 lg:border-r lg:border-rule lg:px-16 lg:pt-8">
          <ol aria-label="What DocChat promises" className="max-w-xl divide-y divide-rule border-y border-rule">
        {PROMISES.map((p, i) => (
          <li key={p.title} className="flex gap-4 py-3.5">
            <span aria-hidden="true" className="mt-0.5 font-mono text-xs text-verdigris">[{i + 1}]</span>
            <div>
              <p className="font-medium">{p.title}</p>
              <p className="text-sm text-ink-soft leading-relaxed">{p.body}</p>
            </div>
          </li>
        ))}
      </ol>
      </div>
    </div>
  );
}
