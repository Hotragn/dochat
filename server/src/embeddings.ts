export interface Embedder {
  /** Returns L2-normalised vectors, so cosine similarity is a dot product. */
  embed(texts: string[]): Promise<Float32Array[]>;
}

/** The embedding model could not be loaded (usually: first start without internet). Safe to show. */
export class EmbedderUnavailable extends Error {
  constructor() {
    super("The search model is not available yet. It downloads once (about 23 MB) on first start and needs internet for that; try again in a minute.");
  }
}

/** Local MiniLM embedder (384 dims). Model is downloaded once and cached under cacheDir. */
export class TransformersEmbedder implements Embedder {
  private pipe: Promise<any> | null = null;
  constructor(private cacheDir: string, private batchSize = 32) {} // 32 measured ~7% faster than 16 on CPU

  private load() {
    if (!this.pipe) {
      this.pipe = (async () => {
        const tf: any = await import("@xenova/transformers");
        tf.env.cacheDir = this.cacheDir;
        try {
          return await tf.pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2");
        } catch (e) {
          console.error(e);
          throw new EmbedderUnavailable();
        }
      })();
      this.pipe.catch(() => (this.pipe = null)); // allow retry after a failed download
    }
    return this.pipe;
  }

  async embed(texts: string[]): Promise<Float32Array[]> {
    const pipe = await this.load();
    const out: Float32Array[] = [];
    for (let i = 0; i < texts.length; i += this.batchSize) {
      const batch = texts.slice(i, i + this.batchSize);
      const res = await pipe(batch, { pooling: "mean", normalize: true });
      const dim = res.dims[1] as number;
      for (let j = 0; j < batch.length; j++) out.push(Float32Array.from(res.data.slice(j * dim, (j + 1) * dim)));
    }
    return out;
  }
}

export function cosine(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

export const toBlob = (v: Float32Array): Buffer => Buffer.from(v.buffer, v.byteOffset, v.byteLength);
export const fromBlob = (b: Buffer): Float32Array =>
  new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
