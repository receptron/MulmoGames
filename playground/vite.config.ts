import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { defineConfig, type Plugin } from "vite";
import { games } from "./games-plugin.ts";

// The site is a few pages: the games we made (index), making one with an assistant (make), playing one somebody
// shared (play — reached as /p/<id>), the same inside an assistant's conversation (view, and voice: the page that makes its speech where the view may not), and the keeper's reports.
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
// Served by vite alone there is no service behind /api: the front page's question about the shelf gets "nothing on
// it", as a site with nowhere to keep one answers, and not a failure for every look at the page.
const withoutService = (): Plugin => {
  const answer = (server: {
    middlewares: {
      use(path: string, handler: (request: unknown, response: { setHeader(name: string, value: string): void; end(body: string): void }) => void): void;
    };
  }): void => {
    // (Nothing is given back: what such a hook returns, vite takes for something to call afterwards.)
    server.middlewares.use("/api/community/games", (_request, response) => {
      response.setHeader("content-type", "application/json; charset=utf-8");
      response.end('{"games":[]}');
    });
    server.middlewares.use("/api/daily/status", (_request, response) => {
      response.setHeader("content-type", "application/json; charset=utf-8");
      response.end(
        JSON.stringify({
          date: new Date().toISOString().slice(0, 10),
          signedIn: false,
          signIn: false,
          completed: { "letter-loom": false, "pebble-pop": false, "lantern-keeper": false, "mosaic-drop": false },
          milestones: { "grove-doubles": false },
          streak: 0,
          playerPoints: 0,
        }),
      );
    });
    // And no day is held (share/held.ts): a game whose day has a secret then has no day, and says nothing of it.
    server.middlewares.use("/api/daily", (_request, response) => {
      response.setHeader("content-type", "application/json; charset=utf-8");
      response.end('{"held":false}');
    });
  };
  return { name: "without-service", configureServer: answer, configurePreviewServer: answer };
};
// The guide the make page hands to an AI is one file, written by `yarn docs` into the whole site's public folder: the
// site that shows only what is finished is given the same one, not a copy to keep in step.
const withGuide = (): Plugin => ({
  name: "with-guide",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "authoring.md", source: readFileSync(here("public/authoring.md"), "utf8") });
  },
});

// The words on the first page that lead to what the finished site does not have (making and sharing a game).
// `--mode featured` builds the site that shows only what is finished (mulmogames.com; featured/ holds its settings):
// the games of featured.json on its front page, and the pages for making, sharing and playing what people make —
// the view an assistant's conversation shows among them, since this site has an MCP server of its own.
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
      ...(featured ? [withGuide()] : []),
      withoutService(),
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
        input: Object.fromEntries(["index", "make", "play", "maker", "list", "view", "voice", "admin"].map((name) => [name, page(name)])),
      },
    },
  };
});
