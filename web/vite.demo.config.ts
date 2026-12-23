import { defineConfig } from "vite";

// Builds the static demo page into web/demo-dist. The page needs no server.
export default defineConfig({
  root: "demo",
  base: "./",
  build: {
    outDir: "../demo-dist",
    emptyOutDir: true,
    target: "es2020",
  },
});
