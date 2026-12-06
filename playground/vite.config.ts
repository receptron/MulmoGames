import { resolve } from "node:path";
import { defineConfig } from "vite";

// The site is a few pages: the games we made (index), making one with an assistant (make), playing one somebody
// shared (play — reached as /p/<id>), the same inside an assistant's conversation (view), and the keeper's reports.
const page = (name: string) => resolve(import.meta.dirname, `${name}.html`);

export default defineConfig({
  appType: "mpa",
  build: { rollupOptions: { input: { index: page("index"), make: page("make"), play: page("play"), view: page("view"), admin: page("admin") } } },
});
