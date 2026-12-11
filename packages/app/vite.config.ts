import { defineConfig, defaultClientConditions } from "vite";

export default defineConfig({
  resolve: {
    // Use the workspace packages' TypeScript sources directly (no build step in dev).
    conditions: ["source", ...defaultClientConditions],
  },
  ssr: { resolve: { conditions: ["source"] } },
  server: { port: 5173 },
  build: { outDir: "dist", emptyOutDir: true },
});
