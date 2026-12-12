export interface Chunk {
  page: number;
  /** "page 3" for PDFs; "Heading, lines 12-30" for text files. */
  location: string;
  text: string;
}

export interface PageText {
  page: number;
  text: string;
  location?: string;
}

export interface ChunkOptions {
  maxChars: number; // target upper bound for a chunk
  overlapChars: number; // trailing text from the previous chunk repeated at the start of the next
}

export const DEFAULT_CHUNK: ChunkOptions = { maxChars: 900, overlapChars: 150 };

/** A line looks tabular if it has column gaps (3+ spaces / tabs / pipes) or is mostly numeric fields. */
export function isTableLine(line: string): boolean {
  const t = line.trim();
  if (/ {3,}|\t|\|/.test(t)) return true;
  // The tail of a wrapped sentence is often mostly figures ("than January 15, 2029."). It starts in
  // lower case or ends the sentence; a table row without column gaps does neither.
  if (/^[a-z]/.test(t) || /[.!?]["')\]]?$/.test(t)) return false;
  const toks = t.split(/\s+/);
  const nums = toks.filter((t) => /^[\d.,%$€£()\-+/:]+$/.test(t)).length;
  return toks.length >= 3 && nums / toks.length >= 0.5;
}

interface Block {
  text: string;
  table: boolean;
}

/** Split a page into blocks: paragraphs (blank-line separated) and runs of table lines (kept whole). */
function toBlocks(pageText: string): Block[] {
  const blocks: Block[] = [];
  for (const para of pageText.split(/\n\s*\n/)) {
    const lines = para.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim());
    let buf: string[] = [];
    let bufTable = false;
    const flush = () => {
      if (!buf.length) return;
      // Prose lines are re-flowed into one paragraph; table lines keep their line breaks.
      blocks.push({ text: bufTable ? buf.join("\n") : buf.join(" ").replace(/\s+/g, " "), table: bufTable });
      buf = [];
    };
    for (const l of lines) {
      const t = isTableLine(l);
      if (buf.length && t !== bufTable) flush();
      bufTable = t;
      buf.push(l);
    }
    flush();
  }
  return blocks;
}

function splitProse(text: string, max: number): string[] {
  const sentences = text.match(/[^.!?]+(?:[.!?]+["')\]]*\s+|$)/g) ?? [text];
  const out: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if ((cur + s).length > max && cur) {
      out.push(cur.trim());
      cur = "";
    }
    cur += s;
    while (cur.length > max) {
      // a single "sentence" longer than max: hard split on whitespace
      let cut = cur.lastIndexOf(" ", max);
      if (cut < max * 0.5) cut = max;
      out.push(cur.slice(0, cut).trim());
      cur = cur.slice(cut);
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function splitTable(text: string, max: number): string[] {
  const out: string[] = [];
  let cur: string[] = [];
  let len = 0;
  for (const l of text.split("\n")) {
    if (len + l.length + 1 > max && cur.length) {
      out.push(cur.join("\n"));
      cur = [];
      len = 0;
    }
    cur.push(l);
    len += l.length + 1;
  }
  if (cur.length) out.push(cur.join("\n"));
  return out;
}

/** Chunks never span pages (or text-file sections), so every chunk has an exact location. */
export function chunkPages(pages: PageText[], opts: ChunkOptions = DEFAULT_CHUNK): Chunk[] {
  const chunks: Chunk[] = [];
  for (const { page, text, location = `page ${page}` } of pages) {
    // Normalise into blocks no larger than maxChars. Tables stay whole when they fit.
    const units: Block[] = [];
    for (const b of toBlocks(text)) {
      if (b.text.length <= opts.maxChars) units.push(b);
      else for (const t of b.table ? splitTable(b.text, opts.maxChars) : splitProse(b.text, opts.maxChars))
        units.push({ text: t, table: b.table });
    }
    let cur: Block[] = [];
    let len = 0;
    const emit = () => {
      if (!cur.length) return;
      chunks.push({ page, location, text: cur.map((b) => b.text).join("\n\n") });
      // carry the tail as overlap, but never slice a table block in half
      const last = cur[cur.length - 1];
      cur = last.text.length <= opts.overlapChars ? [last] : [];
      len = cur.reduce((n, b) => n + b.text.length + 2, 0);
    };
    let fresh = true; // true while `cur` holds only overlap carried from the previous chunk
    for (const u of units) {
      if (len + u.text.length + 2 > opts.maxChars && cur.length && !fresh) emit();
      else if (len + u.text.length + 2 > opts.maxChars && cur.length && fresh) {
        cur = [];
        len = 0;
      }
      cur.push(u);
      len += u.text.length + 2;
      fresh = false;
    }
    if (!fresh) emit();
  }
  return chunks.filter((c) => c.text.trim().length > 0);
}
