import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildAnswer, isFollowUp, isRelevant, isSummaryQuestion } from "../src/answer.js";
import { loadConfig } from "../src/config.js";
import { findHeadings } from "../src/outline.js";
import { rank, type Row } from "../src/retrieval.js";
import { splitTextDoc } from "../src/textdoc.js";
import { ask, makeCtx, signup, upload, type Ctx } from "./helpers.js";
import { makePdf } from "./makePdf.js";

const md = `# Returns Guide

Use this guide when a customer wants to send something back.

## Refunds

Refunds are paid to the original card within 14 days of receiving the item.

## Exclusions

Gift cards and opened software are not covered by the returns policy.

| Item type | Return window |
|-----------|---------------|
| Clothing  | 60 days       |
| Laptops   | 15 days       |
`;
const mdBuf = Buffer.from(md);
const uploadText = (agent: any, name: string, data: Buffer) => agent.post("/api/documents").attach("file", data, { filename: name, contentType: "text/plain" });

let ctx: Ctx;
beforeEach(() => { ctx = makeCtx(); });
afterEach(() => ctx.cleanup());

describe("text and Markdown documents", () => {
  it("splits into sections with exact line ranges and heading labels", () => {
    const s = splitTextDoc(md, "markdown");
    const refunds = s.find((x) => x.text.includes("original card"))!;
    expect(refunds.location).toBe("Refunds, lines 5-7");
    const lines = md.split("\n");
    expect(lines[6]).toContain("original card"); // line 7 (1-based)
  });

  it("answers from a Markdown file and cites section + lines instead of a page", async () => {
    const u = await signup(ctx, "u@example.com");
    const r = await uploadText(u, "returns.md", mdBuf);
    expect(r.status).toBe(201);
    expect(r.body.document).toMatchObject({ kind: "markdown", version: 1 });
    expect(r.body.document.outline).toEqual(["Returns Guide", "Refunds", "Exclusions"]);
    expect(r.body.document.suggestions[0]).toBe("What is this document about?");
    expect(r.body.document.suggestions).toContain("What does the document say about Refunds?");

    const a = await ask(u, "How quickly are refunds paid?");
    expect(a.body.found).toBe(true);
    expect(a.body.citations[0]).toMatchObject({ document: "returns.md", location: "Refunds, lines 5-7" });
    expect(a.body.answer).toContain("14 days");

    // exact figure from a Markdown table, with the header row kept for meaning
    const t = await ask(u, "What is the return window for laptops?");
    expect(t.body.answer).toMatch(/Item type[\s\S]*Laptops\s*\|\s*15 days/);
  });

  it("versions and deletes text files by name like PDFs", async () => {
    const u = await signup(ctx, "u@example.com");
    await uploadText(u, "notes.txt", Buffer.from("The office opens at 9am."));
    const v2 = await uploadText(u, "notes.txt", Buffer.from("The office opens at 8am."));
    expect(v2.body).toMatchObject({ replaced: true, document: { version: 2, kind: "text" } });
    const a = await ask(u, "When does the office open?");
    expect(a.body.citations.every((c: any) => c.version === 2 && c.passage.includes("8am"))).toBe(true);
  });
});

describe("chat history", () => {
  it("keeps answers with their citations, and deleting a document deletes the answers that quoted it", async () => {
    const u = await signup(ctx, "u@example.com");
    const doc = await upload(u, "policy.pdf", makePdf([["Refund requests must be filed within thirty days of delivery."]]));
    await uploadText(u, "returns.md", mdBuf);
    const a1 = await ask(u, "When must refund requests be filed?");
    const a2 = await ask(u, "Who painted the Mona Lisa?"); // refusal quotes nothing
    const a3 = await ask(u, "What is the return window for laptops?");
    let h = (await u.get("/api/chat/history")).body.turns;
    expect(h.map((t: any) => t.id)).toEqual([a1.body.turnId, a2.body.turnId, a3.body.turnId]);
    expect(h[0].answer.citations[0]).toMatchObject({ document: "policy.pdf", passage: expect.stringContaining("thirty days") });

    await u.delete(`/api/documents/${doc.body.document.id}`);
    h = (await u.get("/api/chat/history")).body.turns;
    expect(JSON.stringify(h)).not.toContain("thirty days");
    expect(h.map((t: any) => t.id)).toEqual([a2.body.turnId, a3.body.turnId]);
  });

  it("replacing a document removes answers quoting the old version", async () => {
    const u = await signup(ctx, "u@example.com");
    await upload(u, "h.pdf", makePdf([["The warranty period is twelve months."]]));
    await ask(u, "How long is the warranty period?");
    await upload(u, "h.pdf", makePdf([["The warranty period is twenty-four months."]]));
    const h = (await u.get("/api/chat/history")).body.turns;
    expect(JSON.stringify(h)).not.toContain("twelve");
  });

  it("lets a user delete one turn or all turns, and never another user's", async () => {
    const u = await signup(ctx, "u@example.com");
    const other = await signup(ctx, "o@example.com");
    const t1 = (await ask(u, "first question")).body.turnId;
    await ask(u, "second question");
    expect((await other.delete(`/api/chat/history/${t1}`)).status).toBe(404);
    expect((await other.get("/api/chat/history")).body.turns).toEqual([]);
    expect((await u.delete(`/api/chat/history/${t1}`)).status).toBe(200);
    expect((await u.get("/api/chat/history")).body.turns).toHaveLength(1);
    expect((await u.delete("/api/chat/history")).body.deleted).toBe(1);
    expect((await u.get("/api/chat/history")).body.turns).toEqual([]);
  });
});

describe("asking", () => {
  it("scopes a question to one document", async () => {
    const u = await signup(ctx, "u@example.com");
    const a = await upload(u, "a.pdf", makePdf([["The parking fee is five dollars per day."]]));
    await upload(u, "b.pdf", makePdf([["The parking fee is nine dollars per day at the airport."]]));
    const r = await u.post("/api/chat").send({ question: "What is the parking fee?", documentId: a.body.document.id });
    expect(r.body.citations.length).toBeGreaterThan(0);
    expect(r.body.citations.every((c: any) => c.document === "a.pdf")).toBe(true);
  });

  it("answers 'what is this document about' with an overview stitched from the document itself", async () => {
    const u = await signup(ctx, "u@example.com");
    await upload(u, "lease.pdf", makePdf([["Residential Lease Agreement", "", "This lease is between Harbor Homes and the tenant for Unit 4B."], ["Rent is 1,450 per month."]]));
    const r = await ask(u, "Can you summarise this document?");
    expect(r.body).toMatchObject({ found: true, mode: "extractive" });
    expect(r.body.note).toMatch(/overview/i);
    expect(r.body.answer).toContain("Residential Lease Agreement");
    expect(r.body.citations[0]).toMatchObject({ document: "lease.pdf", page: 1 });
  });

  it("leaves a running header and bare section headings out of the overview", async () => {
    const u = await signup(ctx, "u@example.com");
    const hdr = "Acme Corp | Leave Policy | Internal";
    const pages = Array.from({ length: 4 }, (_, i) => [hdr, "", `${i + 2}. Section ${i + 2}`, "", `Rule ${i + 2}: staff must file form L-${i + 2} at least ${i + 3} days ahead of any leave.`, "", "More detail follows in the appendix for this section."]);
    await upload(u, "leave.pdf", makePdf(pages));
    const r = await ask(u, "What is this document about?");
    expect(r.body.found).toBe(true);
    expect(r.body.answer).not.toContain(hdr);
    expect(r.body.answer).toMatch(/staff must file form/);
  });

  it("flags a figure in the question that the sources do not contain (false premise)", async () => {
    const u = await signup(ctx, "u@example.com");
    await upload(u, "h.pdf", makePdf([["Employees receive 20 days of paid vacation per year."]]));
    const r = await ask(u, "Why do employees receive 30 days of paid vacation?");
    expect(r.body.found).toBe(true);
    expect(r.body.answer).toContain("20 days");
    expect(r.body.note).toMatch(/mentions 30, which does not appear/);
  });

  it("tells a user with no documents to upload one, instead of a bare refusal", async () => {
    const u = await signup(ctx, "u@example.com");
    const r = await ask(u, "What is the deadline?");
    expect(r.body).toMatchObject({ found: false, mode: "refusal", citations: [] });
    expect(r.body.answer).toMatch(/no documents yet/);
  });
});

describe("hybrid retrieval", () => {
  const cfg = loadConfig({ DATA_DIR: process.env.TMPDIR || "/tmp", JWT_SECRET: "x", SIMILARITY_THRESHOLD: "0.3" });
  const v = (...xs: number[]) => { const a = new Float32Array(4); xs.forEach((x, i) => (a[i] = x)); const n = Math.hypot(...a) || 1; return a.map((x) => x / n); };
  const row = (id: number, text: string, vec: Float32Array): Row => ({ chunkId: id, documentId: 1, documentName: "d", version: 1, page: id, location: `page ${id}`, text, embedding: vec });

  it("lets an exact code or figure lift a chunk that embeddings rank lower", () => {
    const q = v(1, 0, 0, 0);
    const rows = [
      row(1, "General notes about part numbers and ordering.", v(0.9, 0.44, 0, 0)), // semantically closest
      row(2, "Part AX-7731 costs 412.50 per unit.", v(0.8, 0.6, 0, 0)),
      row(3, "Unrelated cafeteria menu.", v(0, 0, 1, 0)),
    ];
    const hits = rank(rows, q, "What does part AX-7731 cost?", 3);
    expect(hits[0].chunkId).toBe(2);
    expect(hits[0].lexical).toBeGreaterThan(0.9);
    expect(hits[1].chunkId).toBe(1);
  });

  it("does not let common words rescue a question about something absent", () => {
    const rows = [row(1, "The policy covers the policy holder under this policy.", v(0.25, 1, 0, 0))];
    const [h] = rank(rows, v(1, 0, 0, 0), "Does the policy cover pets?", 1);
    expect(h.lexical).toBeLessThan(0.5); // "pet" appears nowhere, so it carries most of the weight
    expect(isRelevant(h, cfg)).toBe(false);
  });

  it("a strong lexical match still needs to be semantically close", () => {
    const rows = [row(1, "Clause 14.2 termination notice.", v(0.1, 1, 0, 0))];
    const [h] = rank(rows, v(1, 0, 0, 0), "clause 14.2 termination notice", 1);
    expect(h.lexical).toBe(1);
    expect(isRelevant(h, cfg)).toBe(false); // cosine ~0.1 is far below threshold - slack
  });
});

describe("questions about something the documents never mention", () => {
  const cfg = loadConfig({ DATA_DIR: process.env.TMPDIR || "/tmp", JWT_SECRET: "x", SIMILARITY_THRESHOLD: "0.35", OLLAMA_HOST: "", OLLAMA_MODEL: "" });
  const v = (...xs: number[]) => { const a = new Float32Array(4); xs.forEach((x, i) => (a[i] = x)); const n = Math.hypot(...a) || 1; return a.map((x) => x / n); };
  const rows: Row[] = [
    { chunkId: 1, documentId: 1, documentName: "report.pdf", version: 1, page: 4, location: "page 4", text: "Quarterly revenue for the Alpine region was 12.4 million.", embedding: v(1, 0.95, 0, 0) },
    { chunkId: 2, documentId: 1, documentName: "report.pdf", version: 1, page: 1, location: "page 1", text: "Ingrid Valtonen is the Chief Executive Officer.", embedding: v(1, 0.4, 0, 0) },
  ];

  it("reports question words that appear in none of the searched chunks", () => {
    const [h] = rank(rows, v(1, 0, 0, 0), "What was the revenue of the Antarctica region?", 1);
    expect(h.unseen).toEqual(["antarctica"]);
  });

  it("refuses when such a word is present and the best passage is only marginally similar", async () => {
    const hits = rank(rows, v(0, 0.537, 0.8436, 0), "What was the revenue of the Antarctica region?", 2); // cosine ~0.37 to the Alpine passage
    expect(hits[0].score).toBeGreaterThanOrEqual(0.35);
    expect(hits[0].score).toBeLessThan(0.4);
    const a = await buildAnswer("What was the revenue of the Antarctica region?", hits, cfg, null);
    expect(a.found).toBe(false);
    expect(a.citations).toEqual([]);
  });

  it("answers a clearly similar passage but names the missing words in a note", async () => {
    const hits = rank(rows, v(1, 0.4, 0, 0), "Who is the Chief Technology Officer?", 2);
    const a = await buildAnswer("Who is the Chief Technology Officer?", hits, cfg, null);
    expect(a.found).toBe(true);
    expect(a.note).toMatch(/never mention "Technology"/);
    expect(a.note).toMatch(/may not answer/);
  });

  it("quotes a missing word whole even when it has accented letters", async () => {
    const hits = rank(rows, v(1, 0.4, 0, 0), "¿Cuántos ejecutivos hay?", 2);
    const a = await buildAnswer("¿Cuántos ejecutivos hay?", hits, cfg, null);
    if (a.note) expect(a.note).not.toMatch(/"Cu"|"ntos"/);
    if (a.note) expect(a.note).toMatch(/"Cuántos"/);
  });
});

describe("question shapes and outlines", () => {
  it("recognises overview and follow-up questions", () => {
    expect(isSummaryQuestion("What is this document about?")).toBe(true);
    expect(isSummaryQuestion("summarize my files")).toBe(true);
    expect(isSummaryQuestion("What is the refund policy?")).toBe(false);
    expect(isFollowUp("what about part-time staff?")).toBe(true);
    expect(isFollowUp("and when does it end?")).toBe(true);
    expect(isFollowUp("What is the notice period for terminating the lease agreement early?")).toBe(false);
  });

  it("finds headings in PDF text without assuming a document type", () => {
    const pages = [{ page: 1, text: "Travel Policy\nThis policy applies to all staff who travel for work.\n\n2.1 Booking Flights\nBook economy class for flights under six hours.\nTOTAL   400   500" }];
    expect(findHeadings(pages, "pdf")).toEqual(["Travel Policy", "2.1 Booking Flights"]);
  });
});
