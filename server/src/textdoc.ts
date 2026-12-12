import type { PageText } from "./chunker.js";

export type TextKind = "text" | "markdown";

/** Thrown for text files we will not ingest; `message` is safe to show to the user. */
export class TextDocError extends Error {
  constructor(message: string, public status = 422) {
    super(message);
  }
}

/** Decode an uploaded text file. Rejects binary content renamed to .txt/.md. */
export function decodeText(data: Buffer): string {
  const head = data.subarray(0, 8192);
  if (head.includes(0)) throw new TextDocError("This file is not plain text (it contains binary data). Upload a PDF, .txt or .md file.", 415);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    text = data.toString("latin1"); // older Windows-encoded text files
  }
  return text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
}

const HEADING = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/;
const SECTION_CHARS = 900; // about one chunk, so a citation's line range stays tight

/**
 * Split a text file into sections that play the role of pages: they start at Markdown headings and at
 * paragraph boundaries, stay near one chunk in size, and carry an exact 1-based line range.
 */
export function splitTextDoc(text: string, kind: TextKind): PageText[] {
  const lines = text.split("\n");
  const sections: PageText[] = [];
  let heading = "";
  let start = -1; // index of first line in the current section
  let buf: string[] = [];
  let len = 0;

  const flush = (endIdx: number) => {
    const body = buf.join("\n").trim();
    if (body) {
      let a = start;
      while (a < endIdx && !lines[a].trim()) a++;
      let b = endIdx;
      while (b > a && !lines[b].trim()) b--;
      const range = a === b ? `line ${a + 1}` : `lines ${a + 1}-${b + 1}`;
      sections.push({ page: sections.length + 1, location: heading ? `${heading}, ${range}` : range, text: body });
    }
    buf = [];
    len = 0;
    start = -1;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const h = kind === "markdown" ? line.match(HEADING) : null;
    if (h) {
      flush(i - 1);
      heading = h[2].replace(/[*_`]/g, "").trim().slice(0, 80);
    }
    // break at a blank line once the section is big enough, never inside a paragraph or table
    if (!line.trim() && len >= SECTION_CHARS * 0.6) {
      flush(i - 1);
      continue;
    }
    if (start < 0) start = i;
    buf.push(line);
    len += line.length + 1;
    if (len >= SECTION_CHARS * 2) flush(i); // very long paragraph or no blank lines at all: cut at a line end
  }
  flush(lines.length - 1);
  return sections;
}
