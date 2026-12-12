import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

export interface ParsedPage {
  page: number; // 1-based
  text: string; // lines joined by \n; blank line = paragraph break
}

interface Item {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

let pdfjsPromise: Promise<any> | null = null;
function pdfjs() {
  pdfjsPromise ??= import("pdfjs-dist/legacy/build/pdf.mjs");
  return pdfjsPromise;
}

/** Rebuild reading-order lines from positioned text items. Wide x-gaps become
 *  3 spaces so table columns stay visibly separated; big y-gaps become blank lines. */
export function itemsToText(items: Item[]): string {
  const rows: { y: number; h: number; items: Item[] }[] = [];
  for (const it of items) {
    if (!it.str.trim()) continue;
    const row = rows.find((r) => Math.abs(r.y - it.y) <= Math.max(2, Math.min(r.h, it.h || r.h) * 0.4));
    if (row) row.items.push(it);
    else rows.push({ y: it.y, h: it.h || 10, items: [it] });
  }
  rows.sort((a, b) => b.y - a.y); // PDF y grows upwards
  const lines: string[] = [];
  let prev: { y: number; h: number } | null = null;
  for (const row of rows) {
    row.items.sort((a, b) => a.x - b.x);
    let line = "";
    let endX: number | null = null;
    for (const it of row.items) {
      if (endX !== null) {
        const gap = it.x - endX;
        const charW = Math.max(1, it.h * 0.3);
        // a bullet glyph set apart from its text is a list item, not a table column
        if (gap > charW * 2.5) line += /^\s*[-•·*▪●◦–o]\s*$/.test(line) ? " " : "   ";
        else if (gap > charW * 0.3 && !line.endsWith(" ") && !it.str.startsWith(" ")) line += " ";
      }
      line += it.str;
      endX = it.x + it.w;
    }
    // a big vertical gap, or a change of font size (heading -> body), starts a new paragraph
    if (prev && (prev.y - row.y > Math.max(row.h, prev.h) * 1.8 || Math.abs(row.h - prev.h) > Math.min(row.h, prev.h) * 0.15)) lines.push("");
    lines.push(line.replace(/[ \t]+$/g, ""));
    prev = row;
  }
  return lines.join("\n");
}

/** Thrown for PDFs we cannot read; `message` is safe to show to the user. */
export class PdfError extends Error {
  constructor(message: string, public status = 422) {
    super(message);
  }
}

/** Key for comparing edge lines across pages. Only page labels and a bare leading/trailing number are
 *  generalised, so a body line that differs by a figure (a subtotal, a date) is never mistaken for a footer. */
const norm = (l: string) =>
  l.trim().toLowerCase().replace(/\s+/g, " ")
    .replace(/\bpage\s+\d+(\s*(of|\/)\s*\d+)?/g, "page #")
    .replace(/^\d+(\s*(of|\/)\s*\d+)?$/, "#")
    .replace(/^\d+\s+(?=\D)|(?<=\D)\s+\d+$/g, " # ")
    .trim();
const isPageLabel = (n: string) => /\bpage #|# (of|\/) #|^#$|^- # -$/.test(n);

/**
 * Remove running headers and footers: lines among the first/last three of a page that repeat
 * (ignoring digits, so "Page 3 of 12" matches "Page 4 of 12") on most pages. Table rows are kept
 * even when repeated, because a table header on every page carries the column names.
 */
export function stripRepeatedLines(pages: ParsedPage[]): ParsedPage[] {
  if (pages.length < 2) return pages;
  // with only two pages, only the very first and last line of each page can be a running header/footer
  const depth = pages.length < 3 ? 1 : 3;
  const edge = (lines: string[]) => {
    const idx = lines.map((l, i) => (l.trim() ? i : -1)).filter((i) => i >= 0);
    return new Set([...idx.slice(0, depth), ...idx.slice(-depth)]);
  };
  const split = pages.map((p) => p.text.split("\n"));
  const counts = new Map<string, number>();
  for (const lines of split) {
    const seen = new Set<string>();
    for (const i of edge(lines)) seen.add(norm(lines[i]));
    for (const n of seen) counts.set(n, (counts.get(n) ?? 0) + 1);
  }
  const bar = pages.length < 3 ? pages.length : Math.max(3, Math.ceil(pages.length * 0.6));
  const repeated = new Set([...counts].filter(([n, c]) => c >= bar && n.length > 0).map(([n]) => n));
  if (!repeated.size) return pages;
  return pages.map((p, k) => {
    const lines = split[k];
    const drop = edge(lines);
    const kept = lines.filter((l, i) => {
      if (!drop.has(i) || !repeated.has(norm(l))) return true;
      return / {3,}|\t|\|/.test(l.trim()) && !isPageLabel(norm(l)); // keep repeated table header rows
    });
    return { page: p.page, text: kept.join("\n").replace(/^\n+/, "") };
  });
}

export async function parsePdf(data: Uint8Array, maxPages = Infinity): Promise<ParsedPage[]> {
  const lib = await pdfjs();
  const require = createRequire(import.meta.url);
  const pkgDir = path.dirname(require.resolve("pdfjs-dist/package.json"));
  const task = lib.getDocument({
    data: new Uint8Array(data), // pdfjs takes ownership of the buffer
    useSystemFonts: true,
    isEvalSupported: false,
    verbosity: 0,
    standardFontDataUrl: pathToFileURL(path.join(pkgDir, "standard_fonts") + path.sep).href,
  });
  let doc;
  try {
    doc = await task.promise;
  } catch (e) {
    await task.destroy().catch(() => {});
    const name = (e as Error)?.name ?? "";
    if (name === "PasswordException")
      throw new PdfError("This PDF is password-protected. Remove the password (for example, print it to a new PDF) and upload it again.");
    throw new PdfError("This file could not be read as a PDF. It may be damaged or not really a PDF. Try exporting it to PDF again.");
  }
  const pages: ParsedPage[] = [];
  try {
    if (doc.numPages > maxPages)
      throw new PdfError(`This PDF has ${doc.numPages} pages; the limit is ${maxPages}. Split it into smaller files and upload those.`, 413);
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const items: Item[] = content.items
        .filter((i: any) => typeof i.str === "string")
        .map((i: any) => ({ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width, h: i.height }));
      pages.push({ page: p, text: itemsToText(items) });
      page.cleanup();
    }
  } catch (e) {
    if (e instanceof PdfError) throw e;
    throw new PdfError("Part of this PDF could not be read. It may be damaged. Try exporting it to PDF again.");
  } finally {
    await task.destroy();
  }
  return stripRepeatedLines(pages);
}
