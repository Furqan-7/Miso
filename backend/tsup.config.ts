import { cpSync } from "node:fs";
import { defineConfig } from "tsup";

export default defineConfig({
  entry: { index: "src/index.ts", worker: "src/worker.ts", seed: "src/seed.ts", pdfReader: "src/lib/pdfReader.ts" },
  format: ["esm"],
  platform: "node",
  target: "node20",
  outDir: "dist",
  clean: true,
  sourcemap: true,
  // workspace packages are TypeScript source; bundle them into the API build
  noExternal: ["shared", "db"],
  onSuccess: async () => {
    cpSync("../db/migrations", "dist/migrations", { recursive: true });
  },
});
