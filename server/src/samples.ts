import fs from "node:fs";
import path from "node:path";

export interface Sample {
  name: string; // document name it gets in the user's library
  file: string; // file inside the samples directory
  title: string;
  description: string;
  questions: string[];
}

/** The repo's samples/ folder, found from the working directory (repo root or server/). */
export function findSamplesDir(env: NodeJS.ProcessEnv = process.env): string | null {
  const candidates = [env.SAMPLES_DIR, path.resolve(process.cwd(), "samples"), path.resolve(process.cwd(), "../samples")].filter(Boolean) as string[];
  return candidates.find((d) => fs.existsSync(path.join(d, "index.json"))) ?? null;
}

export function listSamples(dir: string): Sample[] {
  try {
    const list = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8")) as Sample[];
    // only plain file names inside the folder; the manifest is not allowed to point elsewhere
    return list.filter((s) => s.file === path.basename(s.file) && fs.existsSync(path.join(dir, s.file)));
  } catch {
    return [];
  }
}
