/** Small text helpers shared by retrieval (lexical signal), answering and citation checks. */

const STOP = new Set(
  ("a an the is are was were be been being of to in on for and or nor but not no what who whom whose how when where why which " +
    "does do did doing done with by at from as that this these those it its can could would should will shall may might must " +
    "i me my we our you your he she they them their there here about into over under than then so such if any all each " +
    "tell show give find say says said please document documents doc file pdf " +
    "often much many long far get gets got have has had need needs want know explain describe list mean means meaning")
    .split(" "),
);
// Negations matter for meaning ("not covered") but are noise for matching, so they are stopwords here;
// the extractive answer keeps whole sentences, so a negation in the source is always shown to the user.

/** Normalise a number token: "1,200.50" -> "1200.50", "4.5%" handled by the tokenizer. */
const normNum = (t: string) => t.replace(/,(?=\d{3}\b)/g, "");

/** Light stemmer: enough to match "refunds"/"refund", "policies"/"policy", "governed"/"governs". */
function stem(w: string): string {
  if (/\d/.test(w) || w.length <= 3) return w;
  if (w.endsWith("ies") && w.length > 4) w = w.slice(0, -3) + "y";
  else if (/(ss|x|ch|sh)es$/.test(w)) w = w.slice(0, -2);
  else if (w.endsWith("s") && !w.endsWith("ss") && !w.endsWith("us")) w = w.slice(0, -1);
  // "governed", "governing", "governs" -> "govern"; "approved"/"approve" -> "approv"
  if (w.endsWith("ing") && w.length - 3 >= 4) w = w.slice(0, -3);
  else if (w.endsWith("ed") && w.length - 2 >= 4) w = w.slice(0, -2);
  if (w.endsWith("e") && w.length > 4) w = w.slice(0, -1);
  // "effective" -> "effect", "exclusive" -> "exclus" (only -tive/-sive, so "receive" keeps matching "received")
  if (/[ts]iv$/.test(w) && w.length - 3 >= 4) w = w.slice(0, -3);
  return w;
}

/** Content terms of a text: lowercased, stopwords removed, numbers normalised, lightly stemmed. */
export function terms(text: string): string[] {
  const out: string[] = [];
  for (const m of text.toLowerCase().matchAll(/[a-z0-9]+(?:[.,][0-9]+)*/g)) {
    let t = m[0];
    if (/^\d/.test(t)) t = normNum(t).replace(/[.,]$/, "");
    if (STOP.has(t)) continue;
    const s = stem(t);
    if (!STOP.has(s)) out.push(s); // "needed" -> "need", "says" -> "say" are still stopwords
  }
  return out;
}

/** Numbers written with digits ("30", "1,200", "4.5", "2026"), normalised. Ignores [n] citation markers. */
export function numbersIn(text: string): string[] {
  const clean = text.replace(/\[\d+\]/g, " ");
  return [...clean.matchAll(/\d+(?:[.,]\d+)*/g)].map((m) => normNum(m[0]).replace(/\.0+$/, ""));
}

/** Split prose into sentences and keep line structure (table rows stay one "sentence" each). */
export function sentences(text: string): string[] {
  return text
    .split(/\n/)
    // split long lines at sentence ends: punctuation, then space, then a capital or digit ("1.5%" stays whole)
    .flatMap((l) => (l.length > 200 ? l.split(/(?<=[.!?]["')\]]?)\s+(?=["'(\[]?[A-Z0-9])/) : [l]))
    .map((s) => s.trim())
    .filter(Boolean);
}
