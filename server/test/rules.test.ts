import fs from "node:fs";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NOT_FOUND } from "../src/answer.js";
import { retrieve } from "../src/retrieval.js";
import type { Embedder } from "../src/embeddings.js";
import { ask, hashEmbedder, makeCtx, signup, upload, type Ctx } from "./helpers.js";
import { makePdf } from "./makePdf.js";

const warrantyV1 = makePdf([["Acme Handbook"], ["The warranty period is twelve months from purchase."], []]);
const warrantyV2 = makePdf([["Acme Handbook"], ["The warranty period is twenty-four months from purchase."]]);
const countOf = (ctx: Ctx, sql: string, ...p: unknown[]) => (ctx.db.prepare(sql).get(...p) as { n: number }).n;

let ctx: Ctx;
beforeEach(() => { ctx = makeCtx(); });
afterEach(() => ctx.cleanup());

describe("isolation", () => {
  it("rejects unauthenticated access to every protected endpoint", async () => {
    for (const [m, url] of [["get", "/api/documents"], ["post", "/api/documents"], ["delete", "/api/documents/1"], ["post", "/api/chat"], ["get", "/api/auth/me"]] as const)
      expect((await (request(ctx.app) as any)[m](url)).status, `${m} ${url}`).toBe(401);
  });

  it("never lets one user list, retrieve, cite or delete another user's documents", async () => {
    const alice = await signup(ctx, "alice@example.com");
    const bob = await signup(ctx, "bob@example.com");
    const up = await upload(alice, "alice-secret.pdf", makePdf([["The launch codename is Bluebird Falcon."]]));
    expect(up.status).toBe(201);
    const docId = up.body.document.id;

    // Bob has a library of his own, so his question really goes through retrieval
    await upload(bob, "bob-notes.pdf", makePdf([["Bob's grocery list: apples, bread and coffee."]]));
    // Bob sees only his own document
    expect((await bob.get("/api/documents")).body.documents.map((d: any) => d.name)).toEqual(["bob-notes.pdf"]);
    // Bob asks exactly what Alice's document answers -> refusal, no leaked citations
    const res = await ask(bob, "What is the launch codename?");
    expect(res.body).toMatchObject({ found: false, answer: NOT_FOUND, citations: [] });
    // Even the retrieval layer returns nothing for Bob
    const bobId = (ctx.db.prepare("SELECT id FROM users WHERE email = ?").get("bob@example.com") as { id: number }).id;
    const bobHits = await retrieve(ctx.db, hashEmbedder, bobId, "launch codename Bluebird Falcon", { topK: 10 });
    expect(bobHits.map((h) => h.documentName)).toEqual(["bob-notes.pdf"]);
    expect(JSON.stringify(bobHits)).not.toContain("Bluebird");
    // scoping a question to Alice's document id is a 404 for Bob, not a leak
    expect((await bob.post("/api/chat").send({ question: "What is the launch codename?", documentId: docId })).status).toBe(404);
    // Bob can't delete it, and it survives
    expect((await bob.delete(`/api/documents/${docId}`)).status).toBe(404);
    expect(countOf(ctx, "SELECT COUNT(*) n FROM documents WHERE id = ?", docId)).toBe(1);
    expect(countOf(ctx, "SELECT COUNT(*) n FROM chunks WHERE document_id = ?", docId)).toBeGreaterThan(0);
    // Alice still can use it
    const ok = await ask(alice, "What is the launch codename?");
    expect(ok.body.found).toBe(true);
    expect(ok.body.citations[0].document).toBe("alice-secret.pdf");
  });

  it("keeps same-named files separate per user (replacing mine doesn't touch yours)", async () => {
    const alice = await signup(ctx, "alice@example.com");
    const bob = await signup(ctx, "bob@example.com");
    await upload(alice, "notes.pdf", warrantyV1);
    const b = await upload(bob, "notes.pdf", warrantyV2);
    expect(b.status).toBe(201);
    expect(b.body.document.version).toBe(1);
    expect((await alice.get("/api/documents")).body.documents[0].version).toBe(1);
    expect((await ask(alice, "How long is the warranty period?")).body.citations[0].passage).toContain("twelve");
  });
});

describe("versioning", () => {
  it("replaces a same-name upload, bumps the version, and never answers from the old text", async () => {
    const u = await signup(ctx, "u@example.com");
    const v1 = await upload(u, "handbook.pdf", warrantyV1);
    expect(v1.body.document.version).toBe(1);
    const oldFile = (ctx.db.prepare("SELECT stored_path p FROM documents").get() as { p: string }).p;
    expect(fs.existsSync(oldFile)).toBe(true);

    const v2 = await upload(u, "handbook.pdf", warrantyV2);
    expect(v2.status).toBe(200);
    expect(v2.body).toMatchObject({ replaced: true, document: { id: v1.body.document.id, version: 2 } });

    const docs = (await u.get("/api/documents")).body.documents;
    expect(docs).toHaveLength(1);
    expect(docs[0].version).toBe(2);
    expect(fs.existsSync(oldFile)).toBe(false); // old stored file is gone
    expect(countOf(ctx, "SELECT COUNT(*) n FROM chunks WHERE text LIKE '%twelve%'")).toBe(0);

    const a = await ask(u, "How long is the warranty period?");
    expect(a.body.found).toBe(true);
    expect(a.body.citations.every((c: any) => c.version === 2 && !c.passage.includes("twelve"))).toBe(true);
    expect(a.body.citations[0].passage).toContain("twenty-four");
  });

  it("is atomic: a failure mid-replace leaves the previous version fully intact", async () => {
    let fail = false;
    const flaky: Embedder = { embed: async (t) => (fail ? (await hashEmbedder.embed(t)).slice(0, 0) : hashEmbedder.embed(t)) };
    ctx.cleanup();
    ctx = makeCtx({ embedder: flaky });
    const u = await signup(ctx, "u@example.com");
    await upload(u, "handbook.pdf", warrantyV1);
    const before = ctx.db.prepare("SELECT stored_path p, version v FROM documents").get() as { p: string; v: number };

    fail = true; // embedder returns no vectors -> insert throws inside the transaction
    const res = await upload(u, "handbook.pdf", warrantyV2);
    expect(res.status).toBe(500);
    fail = false;

    const after = ctx.db.prepare("SELECT stored_path p, version v FROM documents").get() as { p: string; v: number };
    expect(after).toEqual(before);
    expect(fs.existsSync(before.p)).toBe(true);
    expect(fs.readdirSync(`${ctx.cfg.uploadDir}/1`)).toHaveLength(1); // failed upload's file cleaned up
    const a = await ask(u, "How long is the warranty period?");
    expect(a.body.citations[0].passage).toContain("twelve");
  });
});

describe("deletion", () => {
  it("hard-deletes the document row, its chunks and the stored file, and answers stop using it", async () => {
    const u = await signup(ctx, "u@example.com");
    const up = await upload(u, "handbook.pdf", warrantyV1);
    const id = up.body.document.id;
    const file = (ctx.db.prepare("SELECT stored_path p FROM documents WHERE id = ?").get(id) as { p: string }).p;
    expect(fs.existsSync(file)).toBe(true);
    expect((await ask(u, "How long is the warranty period?")).body.found).toBe(true);

    expect((await u.delete(`/api/documents/${id}`)).status).toBe(200);

    expect(countOf(ctx, "SELECT COUNT(*) n FROM documents")).toBe(0);
    expect(countOf(ctx, "SELECT COUNT(*) n FROM chunks")).toBe(0);
    expect(fs.existsSync(file)).toBe(false);
    expect((await u.get("/api/documents")).body.documents).toEqual([]);
    expect((await ask(u, "How long is the warranty period?")).body).toMatchObject({ found: false, mode: "refusal", citations: [] });
    expect((await u.delete(`/api/documents/${id}`)).status).toBe(404);
  });
});

describe("grounding / refusal", () => {
  it("refuses instead of guessing when nothing is similar enough, and when there are no documents", async () => {
    const u = await signup(ctx, "u@example.com");
    expect((await ask(u, "What is the warranty period?")).body).toMatchObject({ found: false, citations: [] }); // empty library
    await upload(u, "handbook.pdf", warrantyV1);
    const res = await ask(u, "Who painted the Mona Lisa?");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ answer: NOT_FOUND, found: false, mode: "refusal", citations: [] });
  });

  it("answers with document name, correct page number and the exact passage", async () => {
    const u = await signup(ctx, "u@example.com");
    const pdf = makePdf([
      ["Chapter one is about onboarding new employees."],
      ["Refund requests must be filed within thirty days of delivery."],
      [["Region", "Revenue", "Growth"], ["North", "1200", "4.5%"], ["South", "980", "2.1%"]],
    ]);
    await upload(u, "policy.pdf", pdf);
    const r = await ask(u, "When must refund requests be filed?");
    expect(r.body.found).toBe(true);
    expect(r.body.mode).toBe("extractive");
    const c = r.body.citations[0];
    expect(c).toMatchObject({ document: "policy.pdf", page: 2, version: 1 });
    expect(c.passage).toBe("Refund requests must be filed within thirty days of delivery.");
    expect(r.body.answer).toContain("thirty days");

    // table row stays intact on its page
    const t = await ask(u, "South revenue growth");
    expect(t.body.citations[0].page).toBe(3);
    expect(t.body.citations[0].passage).toMatch(/North\s+1200\s+4\.5%\s*\nSouth\s+980\s+2\.1%/);
  });

  it("uses the threshold: the model is never called when retrieval is below it", async () => {
    ctx.cleanup();
    const generate = vi.fn(async () => "Twelve months [1].");
    ctx = makeCtx({ generate, env: { OLLAMA_HOST: "http://ollama.test", OLLAMA_MODEL: "llama3.2" } });
    const u = await signup(ctx, "u@example.com");
    await upload(u, "handbook.pdf", warrantyV1);
    const miss = await ask(u, "Who painted the Mona Lisa?");
    expect(miss.body.found).toBe(false);
    expect(generate).not.toHaveBeenCalled();
  });

  it("Model mode: passes only the user's retrieved chunks, keeps cited sources, refuses uncited/NOT_FOUND output", async () => {
    ctx.cleanup();
    const seen: string[] = [];
    let reply = "It is twelve months [1].";
    const generate = vi.fn(async (_q: string, hits: any[]) => { seen.push(...hits.map((h) => h.text)); return reply; });
    ctx = makeCtx({ generate, env: { OLLAMA_HOST: "http://ollama.test", OLLAMA_MODEL: "llama3.2" } });
    const alice = await signup(ctx, "a@example.com");
    const bob = await signup(ctx, "b@example.com");
    await upload(alice, "handbook.pdf", warrantyV1);
    await upload(bob, "bob.pdf", makePdf([["Bob warranty period is nine hundred days."]]));

    const ok = await ask(alice, "How long is the warranty period?");
    expect(ok.body).toMatchObject({ mode: "ollama", found: true, answer: "It is twelve months [1]." });
    expect(ok.body.citations).toHaveLength(1);
    expect(ok.body.citations[0]).toMatchObject({ document: "handbook.pdf", page: 2 });
    expect(seen.join(" ")).not.toContain("nine hundred");

    reply = "It is twelve months."; // no citation -> discarded, extractive fallback with a note
    const uncited = await ask(alice, "How long is the warranty period?");
    expect(uncited.body.mode).toBe("extractive");
    expect(uncited.body.note).toMatch(/without citations/);

    reply = "I could not find that in your documents.";
    expect((await ask(alice, "How long is the warranty period?")).body).toMatchObject({ found: false, mode: "refusal" });

    generate.mockRejectedValueOnce(new Error("boom")); // provider outage -> still works, extractive
    const down = await ask(alice, "How long is the warranty period?");
    expect(down.body).toMatchObject({ found: true, mode: "extractive" });
  });
});

describe("auth & uploads", () => {
  it("hashes passwords, sets an httpOnly cookie, rejects bad credentials, logs out", async () => {
    const res = await request(ctx.app).post("/api/auth/signup").send({ email: "Me@Example.com", password: "supersecret1" });
    expect(res.status).toBe(201);
    expect(String(res.headers["set-cookie"])).toMatch(/session=.*HttpOnly/i);
    const row = ctx.db.prepare("SELECT email, password_hash h FROM users").get() as { email: string; h: string };
    expect(row.email).toBe("me@example.com");
    expect(row.h).toMatch(/^\$2[aby]\$/);
    expect((await request(ctx.app).post("/api/auth/signup").send({ email: "me@example.com", password: "supersecret1" })).status).toBe(409);
    expect((await request(ctx.app).post("/api/auth/login").send({ email: "me@example.com", password: "wrong-password" })).status).toBe(401);
    const agent = request.agent(ctx.app);
    expect((await agent.post("/api/auth/login").send({ email: "me@example.com", password: "supersecret1" })).status).toBe(200);
    expect((await agent.get("/api/auth/me")).body.user.email).toBe("me@example.com");
    await agent.post("/api/auth/logout");
    expect((await agent.get("/api/auth/me")).status).toBe(401);
  });

  it("rejects non-PDFs and PDFs without text", async () => {
    const u = await signup(ctx, "u@example.com");
    expect((await upload(u, "x.pdf", Buffer.from("not a pdf at all"))).status).toBe(415);
    expect((await upload(u, "empty.pdf", makePdf([[]]))).status).toBe(422);
    expect((await u.get("/api/documents")).body.documents).toEqual([]);
  });
});
