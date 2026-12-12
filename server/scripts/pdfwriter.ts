/** Tiny dependency-free PDF writer for the sample documents and the benchmark: wrapped paragraphs,
 *  bold headings, column tables, and a running header and footer on every page (like real reports). */

export type Block =
  | { h: string } // heading
  | { p: string } // paragraph, wrapped
  | { bullets: string[] }
  | { table: string[][]; cols: number[] } // first row is the header; cols are x offsets from the margin
  | { gap: number };

export interface DocSpec {
  header?: string;
  footer?: (page: number, pages: number) => string;
  blocks: Block[];
}

const W = 612, H = 792, M = 72, TOP = 724, BOTTOM = 72;
const esc = (s: string) => s.replace(/[\\()]/g, (c) => "\\" + c).replace(/[^\x20-\x7e]/g, "-");

function wrap(text: string, size: number, width = W - 2 * M): string[] {
  const max = Math.floor(width / (size * 0.5));
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    if ((line + " " + word).trim().length > max && line) {
      out.push(line);
      line = word;
    } else line = (line + " " + word).trim();
  }
  if (line) out.push(line);
  return out;
}

export function writePdf(spec: DocSpec): Buffer {
  type Op = { font: "F1" | "F2"; size: number; x: number; y: number; text: string };
  const pages: Op[][] = [[]];
  let y = TOP;
  const need = (h: number) => {
    if (y - h < BOTTOM) {
      pages.push([]);
      y = TOP;
    }
  };
  const put = (op: Omit<Op, "y">) => pages[pages.length - 1].push({ ...op, y });

  for (const b of spec.blocks) {
    if ("gap" in b) y -= b.gap;
    else if ("h" in b) {
      need(40);
      y -= 10;
      put({ font: "F2", size: 13, x: M, text: b.h });
      y -= 20;
    } else if ("p" in b) {
      for (const l of wrap(b.p, 10.5)) {
        need(14);
        put({ font: "F1", size: 10.5, x: M, text: l });
        y -= 14;
      }
      y -= 8;
    } else if ("bullets" in b) {
      for (const item of b.bullets) {
        wrap(item, 10.5, W - 2 * M - 14).forEach((l, i) => {
          need(14);
          if (i === 0) put({ font: "F1", size: 10.5, x: M, text: "-" });
          put({ font: "F1", size: 10.5, x: M + 14, text: l });
          y -= 14;
        });
      }
      y -= 8;
    } else {
      b.table.forEach((row, r) => {
        need(15);
        row.forEach((cell, c) => put({ font: r === 0 ? "F2" : "F1", size: 10, x: M + b.cols[c], text: cell }));
        y -= 15;
      });
      y -= 10;
    }
  }

  const n = pages.length;
  const objs: string[] = [];
  objs[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objs[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objs[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
  const kids: number[] = [];
  pages.forEach((ops, i) => {
    const pid = 5 + i * 2;
    kids.push(pid);
    let s = "BT\n";
    const text = (font: string, size: number, x: number, yy: number, t: string) => (s += `/${font} ${size} Tf 1 0 0 1 ${x} ${yy} Tm (${esc(t)}) Tj\n`);
    if (spec.header) text("F1", 8.5, M, H - 40, spec.header);
    for (const o of ops) text(o.font, o.size, o.x, o.y, o.text);
    if (spec.footer) text("F1", 8.5, M, 36, spec.footer(i + 1, n));
    s += "ET";
    objs[pid] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Contents ${pid + 1} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> >>`;
    objs[pid + 1] = `<< /Length ${Buffer.byteLength(s, "latin1")} >>\nstream\n${s}\nendstream`;
  });
  objs[2] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${n} >>`;
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let i = 1; i < objs.length; i++) {
    offsets[i] = Buffer.byteLength(out, "latin1");
    out += `${i} 0 obj\n${objs[i]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objs.length; i++) out += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, "latin1");
}
