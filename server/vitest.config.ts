import { defineConfig } from "vitest/config";

// The first test in a file pays for loading pdfjs and hashing passwords. On a slow or busy machine that
// alone went past vitest's 5 s default and failed isolation tests that were otherwise passing.
export default defineConfig({ test: { testTimeout: 20_000 } });
