import { defineConfig } from "vite";

// Builds the static demo page into web/demo-dist. The page needs no server.
// Relative base "./" keeps every asset and worker path working under a sub
// path such as /carcabin/ on GitHub Pages, and from web/demo/public files
// are copied to the root of the build.
export default defineConfig({
  root: "demo",
  base: "./",
  publicDir: "public",
  build: {
    outDir: "../demo-dist",
    emptyOutDir: true,
    target: "es2020",
  },
});
