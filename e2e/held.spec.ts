// The word of the day (Letter Loom), held by the site: the page has no play of its own — each key is sent, and what
// is shown is what comes back, without the word. The service runs here, in the test, with SQLite behind it; the day
// is the service's (the clock of this machine), since it is the service that says which day it is.
import { expect, test, type Page } from "@playwright/test";
import { handle, type Env } from "../share/api.ts";
import { secretOf } from "../share/held.ts";
import { heldGames } from "../share/held-games.ts";
import { load } from "../share/replay.ts";
import { database } from "../tests/sqlite.ts";

type Summary = { level: number; vars: Record<string, unknown>; outcome: { result: string } | null; daily?: string };
const summary = async (page: Page): Promise<Summary> => JSON.parse((await page.locator(".gs-player").getAttribute("data-state")) ?? "null");
const SECRET = "a secret of the site's";
const { game, levels } = load(heldGames["letter-loom"]!);
const words = (game.data as { words: string[] }).words;

/** A site with signing in that holds days. Signed in or not is a cookie: the test stands where the browser's jar would. */
async function site(page: Page) {
  const env: Env = { SCORES: database(), X_CLIENT_ID: "client-id", DAILY_SECRET: SECRET, held: heldGames };
  const raw = (env.SCORES as ReturnType<typeof database>).raw;
  const token = "s".repeat(40);
  const jar = { cookie: false };
  await page.route(/\/api\//, async (route) => {
    const request = route.request();
    const body = request.postData();
    const headers = { ...request.headers(), ...(jar.cookie ? { cookie: `__Host-mg_session=${token}` } : {}) };
    const response = await handle(new Request(request.url(), { method: request.method(), headers, ...(body === null ? {} : { body }) }), env);
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  const signIn = async () => {
    const at = new Date().toISOString();
    raw
      .prepare("INSERT INTO users (id, handle, handle_lower, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run("user000000000001", "hazel_x", "hazel_x", "Hazel", at, at);
    const hash = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))).toString("hex");
    raw.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)").run(hash, "user000000000001", 4_102_444_800, at);
    jar.cookie = true;
  };
  return { raw, signIn };
}
const type = async (page: Page, word: string) => {
  for (const [at, letter] of [...word].entries()) {
    await page.keyboard.press(letter);
    // Each key is answered by the site before the next is typed on.
    await expect.poll(async () => (await summary(page)).vars.typed).toBe(word.slice(0, at + 1));
  }
};

test("Letter Loom: with no site holding the day there is no Daily, and the levels play as ever", async ({ page }) => {
  await page.goto("/?daily#letter-loom");
  await expect(page.locator(".gs-player")).toHaveAttribute("data-state", /"level":0/);
  await expect(page.locator(".gs-daily")).toBeHidden();
  expect((await summary(page)).daily).toBeUndefined();
  expect((await summary(page)).vars.answer).toBe("bloom");
});

test("Letter Loom: the word of the day is played signed in — the Daily button is the way in for anybody else", async ({ page }) => {
  await site(page);
  await page.goto("/?daily#letter-loom");
  const daily = page.locator(".gs-daily");
  await expect(daily).toHaveText("Daily: sign in");
  // Nothing of the day is on the page: what plays is the first level, as it is drawn.
  expect(await summary(page)).toMatchObject({ level: 0, vars: { answer: "bloom" } });
  expect((await summary(page)).daily).toBeUndefined();
  // Pressed, it leads to signing in and back to the day of this game.
  await page.route(/\/api\/auth\/x\/start/, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<p id=way>the way in</p>" }));
  await daily.click();
  await expect(page.locator("#way")).toBeVisible();
  expect(new URL(page.url()).searchParams.get("next")).toBe("/?daily#letter-loom");
});

test("Letter Loom: the day's word is never on the page until the play has ended, and there is one play a day", async ({ page }) => {
  const { raw, signIn } = await site(page);
  await signIn();
  const today = new Date().toISOString().slice(0, 10);
  const word = await secretOf(SECRET, game, levels, today);
  const wrong = words.find((other) => other !== word)!;
  await page.goto("/?daily#letter-loom");
  const player = page.locator(".gs-player");
  await expect(player).toHaveAttribute("data-state", new RegExp(`"daily":"${today}"`));
  await expect(page.locator(".gs-daily")).toHaveAttribute("aria-pressed", "true");
  expect(await summary(page)).toMatchObject({ level: 0, vars: { answer: "", row: 0, tries: 6 }, outcome: null });

  // A guess that is not the word: judged by the site, and the row moves on.
  await type(page, wrong);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await summary(page)).vars.row).toBe(1);
  expect((await summary(page)).vars.answer).toBe("");
  // Nothing begins it again: R is a letter here, and there is no restart of a held day.
  expect(await page.content()).not.toContain(word.toUpperCase());

  // The word: the play is won, told whole, and earns the day's point.
  await type(page, word);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await summary(page)).outcome?.result).toBe("win");
  expect((await summary(page)).vars.answer).toBe(word);
  await expect(page.locator(".gs-toast").filter({ hasText: "point" })).toHaveText("+1 point — 1 in all");
  await expect(page.locator(".gs-once")).toHaveText("One play a day — tomorrow's is another.");
  await expect(page.locator(".gs-overlay button", { hasText: "Play again" })).toHaveCount(0);
  await expect(page.locator(".gs-overlay .gs-next-daily")).toBeVisible();
  const shared = (await player.getAttribute("data-share"))!.split("\n");
  expect(shared[0]).toMatch(/^Letter Loom — Daily #/);
  expect(shared[1]).toBe("Woven in 2 of 6");
  expect(shared[2]).toMatch(/\/\?daily#letter-loom$/);
  expect(raw.prepare("SELECT status, inputs FROM daily_attempts").all()).toEqual([{ status: "win", inputs: 12 }]);
  expect(raw.prepare("SELECT player_points FROM users").get()).toEqual({ player_points: 1 });

  // Opened again, it is the same play, ended: there is no other today.
  await page.reload();
  await expect.poll(async () => (await summary(page)).outcome?.result).toBe("win");
  await expect(page.locator(".gs-once")).toBeVisible();
  // Off, the levels are there to play as ever, on the page alone.
  await page.locator(".gs-daily").click();
  await expect(page.locator(".gs-daily")).toHaveAttribute("aria-pressed", "false");
  expect(await summary(page)).toMatchObject({ level: 0, vars: { answer: "bloom", row: 0 }, outcome: null });
  expect((await summary(page)).daily).toBeUndefined();
});
