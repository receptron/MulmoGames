import { resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { defineConfig, type Plugin } from "vite";
import { games } from "./games-plugin.ts";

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

const here = (path: string) => resolve(import.meta.dirname, path);

// The words on the first page that lead to what the finished site does not have (making and sharing a game).
const withoutMaking = (): Plugin => ({
  name: "without-making",
  transformIndexHtml: (html) => html.replace(/<!-- making -->[\s\S]*?<!-- \/making -->/g, ""),
});

// `--mode featured` builds the site that shows only what is finished (mulmogames.com; featured/ holds its settings):
// the games of featured.json, the one page that plays them, and none of the pages about making and sharing.
export default defineConfig(({ mode }) => {
  const featured = mode === "featured";
  // `CANDIDATES=1 yarn dev` (or a build): levels being tried (candidates/<id>/) follow each game's own. Never the
  // site that shows only what is finished.
  const candidates = !featured && process.env.CANDIDATES ? { candidates: here("../candidates") } : {};
  return {
    appType: "mpa",
    plugins: [
      packed(),
      games({ folder: here("../games"), ...(featured ? { featured: here("featured.json") } : {}), ...candidates }),
      ...(featured ? [withoutMaking()] : []),
    ],
    worker: { format: "es", plugins: () => [packed()] },
    server: { headers: apart },
    preview: { headers: apart },
    publicDir: featured ? "public-featured" : "public",
    build: {
      // Beside its own settings: the host's tools look for a site's settings from where its files are.
      outDir: featured ? "../featured/dist" : "dist",
      emptyOutDir: true,
      rollupOptions: {
        input: Object.fromEntries((featured ? ["index"] : ["index", "make", "play", "view", "admin"]).map((name) => [name, page(name)])),
      },
    },
  };
});
