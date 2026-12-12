import { describe, expect, it } from "vitest";
import { chunkPages, isTableLine } from "../src/chunker.js";

describe("chunker", () => {
  it("keeps page numbers and never merges across pages", () => {
    const c = chunkPages([{ page: 1, text: "Alpha paragraph." }, { page: 2, text: "Beta paragraph." }, { page: 5, text: "Gamma." }]);
    expect(c.map((x) => x.page)).toEqual([1, 2, 5]);
  });

  it("splits long text on paragraph boundaries with overlap", () => {
    const paras = Array.from({ length: 8 }, (_, i) => `Paragraph ${i} ` + "word ".repeat(40).trim() + ".");
    const c = chunkPages([{ page: 1, text: paras.join("\n\n") }], { maxChars: 500, overlapChars: 300 });
    expect(c.length).toBeGreaterThan(2);
    expect(c.every((x) => x.text.length <= 500 + 10)).toBe(true);
    // each later chunk begins with the final paragraph of the previous one
    for (let i = 1; i < c.length; i++) {
      const prevLast = c[i - 1].text.split("\n\n").pop()!;
      expect(c[i].text.startsWith(prevLast)).toBe(true);
    }
  });

  it("keeps a table whole instead of shredding it", () => {
    const table = ["Item   Qty   Price", "Pens   10   1.50", "Ink   2   9.99", "Paper   5   4.25"].join("\n");
    const text = "Intro paragraph. ".repeat(20) + "\n\n" + table + "\n\n" + "Outro paragraph. ".repeat(20);
    const c = chunkPages([{ page: 3, text }], { maxChars: 500, overlapChars: 50 });
    expect(c.filter((x) => x.text.includes("Pens   10   1.50")).every((x) => x.text.includes(table))).toBe(true);
  });

  it("keeps a wrapped sentence whole when its last line is mostly a date or amount", () => {
    const text = ["Either party may stop automatic renewal by giving written notice of non-renewal no later", "than January 15, 2029.", "", "The fee is payable on", "March 1, 2027 and 1 June 2028."].join("\n");
    const c = chunkPages([{ page: 1, text }]);
    expect(c[0].text).toContain("no later than January 15, 2029.");
    expect(c[0].text).toContain("payable on March 1, 2027 and 1 June 2028.");
    // rows of numbers without column gaps are still tables
    expect(isTableLine("Q3 41,200 96.2% 18.4")).toBe(true);
    expect(isTableLine("than January 15, 2029.")).toBe(false);
  });

  it("hard-splits oversize paragraphs without losing text", () => {
    const long = "x".repeat(2500);
    const c = chunkPages([{ page: 1, text: long }], { maxChars: 900, overlapChars: 0 });
    expect(c.map((x) => x.text).join("").length).toBe(2500);
  });
});
