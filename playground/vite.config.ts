import { resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { defineConfig, type Plugin } from "vite";

// The site is a few pages: the games we made (index), making one with an assistant (make), playing one somebody
// shared (play — reached as /p/<id>), the same inside an assistant's conversation (view), and the keeper's reports.
const page = (name: string) => resolve(import.meta.dirname, `${name}.html`);

// A page kept apart from other origins may run the voice's synthesizer on several threads: without these two it runs
// on one, several times slower. playground/public/_headers says the same to the site.
const apart = { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" };

// The site's host serves no file over 25 MiB, and the synthesizer's runtime for a graphics processor is larger: it is
// packed here, and the worker that fetches it unpacks it (src/speech-worker.ts knows a packed file by its first bytes).
const MOST = 24 * 1024 * 1024;
const packed = (): Plugin => ({
  name: "pack-large-wasm",
  apply: "build",
  generateBundle(_, bundle) {
    for (const file of Object.values(bundle))
      if (file.type === "asset" && file.fileName.endsWith(".wasm") && typeof file.source !== "string" && file.source.length > MOST)
        file.source = gzipSync(file.source);
  },
});

export default defineConfig({
  appType: "mpa",
  plugins: [packed()],
  worker: { format: "es", plugins: () => [packed()] },
  server: { headers: apart },
  preview: { headers: apart },
  build: { rollupOptions: { input: { index: page("index"), make: page("make"), play: page("play"), view: page("view"), admin: page("admin") } } },
});
