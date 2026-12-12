import type { PageText } from "./chunker.js";
import { isTableLine } from "./chunker.js";
import { terms } from "./text.js";

const MD_HEADING = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/;

/** Does a short PDF line look like a heading? Numbered ("3.2 Refunds"), Title Case, or ALL CAPS. */
export function looksLikeHeading(line: string): boolean {
  const l = line.trim();
  if (l.length < 4 || l.length > 70 || isTableLine(l)) return false;
  if (/[.,;]$/.test(l) || /^[-*•]/.test(l)) return false;
  const words = l.replace(/^(\d+(\.\d+)*\.?|[A-Z]\.|section \d+[:.]?)\s+/i, "").split(/\s+/);
  if (words.length < 1 || words.length > 9) return false;
  const letters = l.replace(/[^A-Za-z]/g, "").length;
  if (letters < l.length * 0.6) return false;
  if (/^(\d+(\.\d+)*\.?)\s+[A-Z]/.test(l)) return true;
  if (l === l.toUpperCase() && letters >= 4) return true;
  const small = new Set(["a", "an", "the", "of", "and", "or", "for", "to", "in", "on", "with", "by", "at", "vs"]);
  const caps = words.filter((w) => /^[A-Z0-9]/.test(w) || small.has(w.toLowerCase())).length;
  return words.length >= 2 && caps === words.length;
}

const clean = (h: string) => h.replace(/[*_`]/g, "").replace(/\s+/g, " ").trim();

/** Section headings in reading order (deduplicated, at most `max`). No document type is assumed. */
export function findHeadings(pages: PageText[], kind: "pdf" | "text" | "markdown", max = 12): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const p of pages) {
    const lines = p.text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      let h: string | null = null;
      if (kind === "markdown") h = raw.match(MD_HEADING)?.[1] ?? null;
      else if (looksLikeHeading(raw)) {
        // a heading is followed by text and is not part of a run of short lines (like an address block)
        const next = lines.slice(i + 1).find((l) => l.trim());
        const prev = i > 0 ? lines[i - 1].trim() : "";
        if (next && next.trim().length > raw.trim().length && !(prev && looksLikeHeading(prev) && kind === "pdf" && prev.length < 20)) h = raw;
      }
      if (!h) continue;
      const c = clean(h);
      const key = c.toLowerCase();
      if (c.length < 3 || seen.has(key)) continue;
      seen.add(key);
      out.push(c);
    }
  }
  // Very long outlines are usually tables of contents or form labels; keep an even spread.
  if (out.length <= max) return out;
  const step = out.length / max;
  return Array.from({ length: max }, (_, i) => out[Math.floor(i * step)]);
}

/** Candidate starter questions built from headings. The caller keeps only those that retrieval can answer. */
export function candidateQuestions(headings: string[]): string[] {
  const qs: string[] = [];
  for (const h of headings) {
    const topic = h.replace(/^(\d+(\.\d+)*\.?|[A-Z]\.|section \d+[:.]?)\s+/i, "").replace(/:$/, "").trim();
    if (terms(topic).length === 0 || /^(introduction|contents|table of contents|appendix|index|overview|summary|purpose|scope|background|general|definitions|miscellaneous|notes|preface|foreword|signatures?)$/i.test(topic)) continue;
    qs.push(`What does the document say about ${topic.length > 3 && topic === topic.toUpperCase() ? topic.toLowerCase() : topic}?`);
  }
  return qs;
}
