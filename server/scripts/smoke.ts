/** End-to-end smoke check against a RUNNING server (default http://localhost:4000, or BASE=...).
 *  Use BASE=http://localhost:3000 to go through the Next.js /api proxy as well. */
import { makePdf } from "../test/makePdf.js";

const BASE = process.env.BASE || "http://localhost:4000";
let cookie = "";
let failed = 0;
const check = (ok: boolean, msg: string, extra?: unknown) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${msg}`);
  if (!ok) { failed++; if (extra !== undefined) console.log("      ", JSON.stringify(extra)); }
};

async function call(method: string, path: string, body?: unknown, form?: FormData) {
  const res = await fetch(BASE + path, {
    method,
    headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) },
    body: form ?? (body ? JSON.stringify(body) : undefined),
  });
  const set = res.headers.get("set-cookie");
  if (set) cookie = set.split(";")[0];
  return { status: res.status, body: (await res.json().catch(() => ({}))) as any, setCookie: set };
}

const pdf = (v: "12" | "24") =>
  makePdf([
    ["Acme Corp Employee Handbook", "", "Welcome to Acme. This handbook describes company policies."],
    ["Vacation Policy", "", `Full-time employees receive ${v === "12" ? "fifteen" : "twenty"} days of paid vacation per year.`, "Unused vacation days do not roll over to the next year."],
    [["Region", "Revenue", "Growth"], ["North", "1200", "4.5%"], ["South", "980", "2.1%"]],
  ]);
const form = (name: string, buf: Buffer) => { const f = new FormData(); f.append("file", new Blob([new Uint8Array(buf)], { type: "application/pdf" }), name); return f; };

const email = `smoke-${Date.now()}@example.com`;
let r = await call("POST", "/api/auth/signup", { email, password: "smoke-test-pw" });
check(r.status === 201 && /HttpOnly/i.test(r.setCookie ?? ""), "signup sets httpOnly session cookie", r);

console.log("(first upload/question may take a while: the embedding model downloads on first run)");
r = await call("POST", "/api/documents", undefined, form("handbook.pdf", pdf("12")));
check(r.status === 201 && r.body.document?.version === 1 && r.body.document?.page_count === 3, "upload PDF -> v1, 3 pages", r);

r = await call("POST", "/api/chat", { question: "How many vacation days do employees get?" });
let c = r.body.citations?.[0];
check(r.body.found === true && c?.document === "handbook.pdf" && c?.page === 2 && /fifteen/.test(c?.passage ?? ""), "question -> answer with citation (handbook.pdf, page 2, exact passage)", r.body);
console.log("      answer:", JSON.stringify(r.body.answer), "| mode:", r.body.mode, "| score:", c?.score);

r = await call("POST", "/api/chat", { question: "What is the capital of Australia?" });
check(r.body.found === false && r.body.citations?.length === 0, "unrelated question -> refusal, no citations", r.body);

r = await call("POST", "/api/documents", undefined, form("handbook.pdf", pdf("24")));
check(r.status === 200 && r.body.document?.version === 2 && r.body.replaced === true, "same-name upload replaces -> v2", r.body);
r = await call("GET", "/api/documents");
check(r.body.documents?.length === 1, "still one document after replace", r.body);
r = await call("POST", "/api/chat", { question: "How many vacation days do employees get?" });
check(/twenty/.test(r.body.citations?.[0]?.passage ?? "") && !/fifteen/.test(JSON.stringify(r.body)), "answer comes from v2 only", r.body);

// A second user sees nothing
const mine = cookie; cookie = "";
await call("POST", "/api/auth/signup", { email: `other-${Date.now()}@example.com`, password: "smoke-test-pw" });
r = await call("POST", "/api/chat", { question: "How many vacation days do employees get?" });
check(r.body.found === false, "other user cannot retrieve my documents", r.body);
const docId = (await (async () => { const s = cookie; cookie = mine; const d = await call("GET", "/api/documents"); cookie = s; return d.body.documents[0].id; })());
r = await call("DELETE", `/api/documents/${docId}`);
check(r.status === 404, "other user cannot delete my document", r.body);
cookie = mine;

r = await call("DELETE", `/api/documents/${docId}`);
check(r.status === 200, "owner deletes document", r.body);
r = await call("POST", "/api/chat", { question: "How many vacation days do employees get?" });
check(r.body.found === false, "after deletion the content is no longer answerable", r.body);

r = await call("POST", "/api/auth/logout");
r = await call("GET", "/api/auth/me");
check(r.status === 401, "logout ends the session", r);

console.log(failed ? `\n${failed} check(s) FAILED` : "\nAll smoke checks passed.");
process.exit(failed ? 1 : 0);
