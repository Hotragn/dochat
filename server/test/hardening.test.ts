import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import { stripRepeatedLines } from "../src/pdf.js";
import { EmbedderUnavailable } from "../src/embeddings.js";
import { ask, makeCtx, signup, upload, type Ctx } from "./helpers.js";
import { makePdf } from "./makePdf.js";

let ctx: Ctx | undefined;
afterEach(() => { ctx?.cleanup(); ctx = undefined; });

/** A structurally valid PDF whose trailer says it is encrypted (standard handler, unknown password). */
function encryptedPdf(): Buffer {
  const plain = makePdf([["Top secret salary table."]]).toString("latin1");
  const hex = (n: number) => "<" + "ab".repeat(n) + ">";
  const body = plain.slice(0, plain.indexOf("xref"));
  const encObj = `99 0 obj\n<< /Filter /Standard /V 1 /R 2 /O ${hex(32)} /U ${hex(32)} /P -4 >>\nendobj\n`;
  const out = body + encObj;
  // rebuild a minimal xref-free trailer; pdfjs reconstructs the table when it is missing
  return Buffer.from(`${out}trailer\n<< /Root 1 0 R /Encrypt 99 0 R /ID [${hex(16)} ${hex(16)}] >>\n%%EOF`, "latin1");
}

describe("rate limiting", () => {
  it("limits sign-in attempts per IP with a clear 429 JSON body and Retry-After", async () => {
    ctx = makeCtx({ env: { RATE_LIMIT_AUTH: "3" } });
    for (let i = 0; i < 3; i++)
      expect((await request(ctx.app).post("/api/auth/login").send({ email: "x@example.com", password: "wrong-password" })).status).toBe(401);
    const r = await request(ctx.app).post("/api/auth/login").send({ email: "x@example.com", password: "wrong-password" });
    expect(r.status).toBe(429);
    expect(r.body.error).toMatch(/Too many sign-in attempts/);
    expect(r.body.retryAfterSeconds).toBeGreaterThan(0);
    expect(Number(r.headers["retry-after"])).toBe(r.body.retryAfterSeconds);
    // signup shares the same budget, so it cannot be used to hammer bcrypt either
    expect((await request(ctx.app).post("/api/auth/signup").send({ email: "y@example.com", password: "long-enough-pw" })).status).toBe(429);
  });

  it("limits questions per user, not globally", async () => {
    ctx = makeCtx({ env: { RATE_LIMIT_CHAT: "2" } });
    const a = await signup(ctx, "a@example.com");
    const b = await signup(ctx, "b@example.com");
    expect((await ask(a, "one")).status).toBe(200);
    expect((await ask(a, "two")).status).toBe(200);
    const third = await ask(a, "three");
    expect(third.status).toBe(429);
    expect(third.body.error).toMatch(/Too many questions/);
    expect((await ask(b, "one")).status).toBe(200); // another user is unaffected
  });

  it("limits uploads per user", async () => {
    ctx = makeCtx({ env: { RATE_LIMIT_UPLOAD: "1" } });
    const a = await signup(ctx, "a@example.com");
    expect((await upload(a, "a.pdf", makePdf([["Alpha text for the first upload."]]))).status).toBe(201);
    expect((await upload(a, "b.pdf", makePdf([["Beta text for the second upload."]]))).status).toBe(429);
  });
});

describe("security headers", () => {
  it("sends no-sniff, no-frame and no-store headers and hides the framework", async () => {
    ctx = makeCtx();
    const r = await request(ctx.app).get("/api/health");
    expect(r.headers["x-content-type-options"]).toBe("nosniff");
    expect(r.headers["x-frame-options"]).toBe("DENY");
    expect(r.headers["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(r.headers["x-powered-by"]).toBeUndefined();
  });
});

describe("upload validation", () => {
  it("rejects files that are not what they claim, in plain language, and stores nothing", async () => {
    ctx = makeCtx();
    const u = await signup(ctx, "u@example.com");
    const cases: [string, Buffer, number, RegExp][] = [
      ["renamed.pdf", Buffer.from("PK\u0003\u0004 this is really a zip file"), 415, /not a PDF/],
      ["corrupt.pdf", Buffer.from("%PDF-1.7\n" + "garbage ".repeat(200)), 422, /could not be read|damaged/],
      ["locked.pdf", encryptedPdf(), 422, /password-protected/],
      ["scan.pdf", makePdf([[], []]), 422, /no readable text|scan/i],
      ["report.docx", Buffer.from("PK\u0003\u0004 word document"), 415, /Unsupported file type/],
      ["binary.txt", Buffer.from([0x00, 0x01, 0x02, 0x41, 0x42]), 415, /not plain text/],
      ["blank.md", Buffer.from("   \n\n  "), 422, /empty/],
      ["nothing.txt", Buffer.alloc(0), 422, /empty/],
    ];
    for (const [name, data, status, msg] of cases) {
      const r = await upload(u, name, data);
      expect(r.status, name).toBe(status);
      expect(r.body.error, name).toMatch(msg);
    }
    expect((await u.get("/api/documents")).body.documents).toEqual([]);
    expect(ctx.db.prepare("SELECT COUNT(*) n FROM chunks").get()).toEqual({ n: 0 });
  });

  it("enforces the page limit before reading the whole file", async () => {
    ctx = makeCtx({ env: { MAX_PAGES: "2" } });
    const u = await signup(ctx, "u@example.com");
    const r = await upload(u, "long.pdf", makePdf([["one"], ["two"], ["three"]]));
    expect(r.status).toBe(413);
    expect(r.body.error).toMatch(/3 pages; the limit is 2/);
  });

  it("treats an identical re-upload as unchanged (no version bump) and strips path parts from names", async () => {
    ctx = makeCtx();
    const u = await signup(ctx, "u@example.com");
    const pdf = makePdf([["The deposit is due on 1 March 2027."]]);
    const first = await upload(u, "../../etc/lease.pdf", pdf);
    expect(first.status).toBe(201);
    expect(first.body.document.name).toBe("lease.pdf");
    const again = await upload(u, "lease.pdf", pdf);
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ unchanged: true, replaced: false, document: { version: 1 } });
  });

  it("warns when many pages have no text (partly scanned)", async () => {
    ctx = makeCtx();
    const u = await signup(ctx, "u@example.com");
    const r = await upload(u, "mixed.pdf", makePdf([["This page has real selectable text about invoices."], [], [], ["More selectable text about the payment schedule."]]));
    expect(r.status).toBe(201);
    expect(r.body.warning).toMatch(/2 of 4 pages had no readable text/);
  });
});

describe("running headers and footers", () => {
  it("removes lines repeated at the top/bottom of most pages but keeps repeated table headers", () => {
    const pages = [1, 2, 3, 4].map((p) => ({
      page: p,
      text: `Acme Corp Confidential ${p}\nItem   Qty   Price\nWidget ${p}   ${p}   9.99\n\nSubtotal for region ${p} is ${p * 100} dollars.\nPage ${p} of 4`,
    }));
    const out = stripRepeatedLines(pages);
    for (const p of out) {
      expect(p.text).not.toContain("Acme Corp Confidential");
      expect(p.text).not.toMatch(/Page \d of 4/);
      expect(p.text).toContain("Item   Qty   Price");
      expect(p.text).toContain(`Subtotal for region ${p.page} is ${p.page * 100} dollars.`);
    }
  });
});

describe("embedding model not available", () => {
  it("answers 503 with a plain message and stores nothing when the model cannot load", async () => {
    ctx = makeCtx({ embedder: { embed: async () => { throw new EmbedderUnavailable(); } } });
    const a = await signup(ctx, "a@example.com");
    const r = await upload(a, "notes.pdf", makePdf([["The deposit is 400 dollars."]]));
    expect(r.status).toBe(503);
    expect(r.body.error).toMatch(/search model is not available yet/);
    expect((await a.get("/api/documents")).body.documents).toEqual([]);
  });
});
