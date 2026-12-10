import { readdirSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 4179);

// The browser tests play the built playground — the same bundle a player would get — not the dev server.
export default defineConfig({
  testDir: "e2e",
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  // CI confirms: the tests marked long (whole plays, several to a test) are run on the machine the work is done on,
  // before a change is pushed, and not again there.
  // Nor are the tests that are one game's own (`e2e/<id>.spec.ts`, named as its folder under games/): every game is
  // still opened and played a little there by e2e/playground.spec.ts, and the pages and the service are tested whole.
  ...(process.env.CI ? { grepInvert: /@long/, testIgnore: readdirSync(new URL("games/", import.meta.url)).map((id) => `**/${id}.spec.ts`) } : {}),
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure", screenshot: "only-on-failure" },
  // No test reaches the internet: any other host is not found. The voice's model (160 MB, fetched by a game with spoken
  // lines) is therefore never fetched here, and such a game is seen to play on without it.
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], launchOptions: { args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"] } },
    },
  ],
  webServer: {
    command: `yarn build:playground && yarn vite preview playground --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
