import { resolve } from "node:path";
import { defineConfig } from "vite";

// The site is a few pages: the games we made (index), making one with an assistant (make), playing one somebody
// shared (play — reached as /p/<id>), the same inside an assistant's conversation (view), and the keeper's reports.
const page = (name: string) => resolve(import.meta.dirname, `${name}.html`);

// A page kept apart from other origins may run the voice's synthesizer on several threads: without these two it runs
// on one, several times slower. playground/public/_headers says the same to the site.
const apart = { "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp" };

export default defineConfig({
  appType: "mpa",
  server: { headers: apart },
  preview: { headers: apart },
  build: { rollupOptions: { input: { index: page("index"), make: page("make"), play: page("play"), view: page("view"), admin: page("admin") } } },
});
