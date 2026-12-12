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
        if (gap > charW * 2.5) line += "   ";
        else if (gap > charW * 0.3 && !line.endsWith(" ") && !it.str.startsWith(" ")) line += " ";
      }
      line += it.str;
      endX = it.x + it.w;
    }
    if (prev && prev.y - row.y > Math.max(row.h, prev.h) * 1.8) lines.push("");
    lines.push(line.replace(/[ \t]+$/g, ""));
    prev = row;
  }
  return lines.join("\n");
}

export async function parsePdf(data: Uint8Array): Promise<ParsedPage[]> {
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
  const doc = await task.promise;
  const pages: ParsedPage[] = [];
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const items: Item[] = content.items
        .filter((i: any) => typeof i.str === "string")
        .map((i: any) => ({ str: i.str, x: i.transform[4], y: i.transform[5], w: i.width, h: i.height }));
      pages.push({ page: p, text: itemsToText(items) });
      page.cleanup();
    }
  } finally {
    await task.destroy();
  }
  return pages;
}
