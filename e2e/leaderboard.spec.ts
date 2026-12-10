// The boards of scores (Pebble Pop), in a real browser. The site's service is run here in the test itself, with
// SQLite to keep things in: the page sends the play it saw, the service plays it again, and the page shows the place.
import { expect, test, type Page } from "@playwright/test";
import { handle, type Env } from "../share/api.ts";
import { ranked } from "../share/ranked.ts";
import { database } from "../tests/sqlite.ts";

type Summary = { vars: { score: number }; outcome: { result: string } | null; seed?: number; daily?: string; width: number; height: number };
const summary = async (page: Page): Promise<Summary> => JSON.parse((await page.locator(".gs-player").getAttribute("data-state")) ?? "null");

/** Clicks every cell, from the bottom up, until no cluster is left. */
async function playOut(page: Page): Promise<Summary> {
  const over = async () => (await summary(page)).outcome !== null;
  // Where each cell's centre is in page pixels, worked out from one look at the board: the inverse of the renderer's camera fit.
  const { width, height } = await summary(page);
  const box = (await page.locator(".gs-canvas").boundingBox())!;
  const scale = Math.max((width + 1.2) / box.width, (height + 1.2) / box.height);
  const rows: [number, number][][] = [];
  for (let y = height - 1; y >= 0; y--)
    rows.push(
      Array.from({ length: width }, (_, x) => [box.x + box.width / 2 + (x + 0.5 - width / 2) / scale, box.y + box.height / 2 + (y + 0.5 - height / 2) / scale]),
    );
  // The result is laid over the board a moment after the play ended — when the last step has been shown — and a click
  // sent to the board just then pressed what lay there instead: "Play again", and the board was dealt again under the
  // clicks still to come. While the board is played out, nothing of the result takes a click.
  const through = await page.addStyleTag({ content: ".gs-overlay, .gs-overlay * { pointer-events: none !important; }" });
  // (Asked whether it is over once a row, not once a click: a click on a board that has ended does nothing, and the
  // asking was most of the time this took on a slow machine.)
  for (let pass = 0; pass < 12 && !(await over()); pass++)
    for (const row of rows) {
      if (await over()) break;
      for (const point of row) await page.mouse.click(...point);
    }
  await through.evaluate((style) => (style as Element).remove());
  await expect.poll(async () => (await summary(page)).outcome?.result).toBe("end");
  return summary(page);
}

let env: Env;
let sent: { status: number; body: any }[];
/** The site's service, answered by the test. */
async function site(page: Page): Promise<void> {
  env = { SCORES: database(), ranked };
  sent = [];
  await page.route(/\/api\//, async (route) => {
    const request = route.request();
    const body = request.postData();
    const response = await handle(
      new Request(request.url(), { method: request.method(), headers: request.headers(), ...(body === null ? {} : { body }) }),
      env,
    );
    const text = await response.text();
    if (request.method() === "POST") sent.push({ status: response.status, body: JSON.parse(text) });
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: text });
  });
}

test("Pebble Pop: a finished play is sent, played again by the site, and placed on today's board and the board of all time", async ({ page }) => {
  test.setTimeout(180_000);
  await site(page);
  // The day is the one the service has too: the page's clock is held where it is.
  const today = new Date().toISOString().slice(0, 10);
  await page.clock.setFixedTime(new Date());
  await page.goto("/?daily#pebble-pop");
  const player = page.locator(".gs-player");
  await expect(player).toHaveAttribute("data-state", new RegExp(`"daily":"${today}"`));

  // The first score asks for a name. Its letters are the name's, not the game's: an 'r' does not deal again.
  const first = await playOut(page);
  const board = page.locator(".gs-overlay .gs-board");
  await expect(board.locator(".gs-board-title")).toHaveText("Today's board");
  await expect(board.locator(".gs-top-row")).toHaveCount(0);
  await board.locator(".gs-name").click();
  await page.keyboard.type("Rozu");
  expect((await summary(page)).outcome?.result).toBe("end");
  await page.keyboard.press("Enter");
  await expect(board.locator(".gs-board-note")).toHaveText("#1 of 1 today · #1 of 1 all time");
  await expect(board.locator(".gs-name")).toHaveCount(0);
  await expect(board.locator(".gs-top-row.gs-you")).toHaveText(`1Rozu${first.vars.score}`);
  // The score is the site's, found by playing the play again — and it is what the page saw.
  expect(JSON.parse((await player.getAttribute("data-rank"))!)).toMatchObject({ score: first.vars.score, name: "Rozu", daily: { date: today, rank: 1 } });
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ status: 201, body: { score: first.vars.score } });
  const key = await page.evaluate(() => window.localStorage.getItem("mulmogames.key"));
  expect(key).toMatch(/^[A-Za-z0-9]{32}$/);
  // The key is kept by the browser and written nowhere on the page.
  expect(await page.content()).not.toContain(key!);

  // Somebody else, a little ahead: put on the day's board as the service would have kept them.
  const raw = (env.SCORES as ReturnType<typeof database>).raw;
  raw.prepare("INSERT INTO players (owner_id, name, plain, created_at) VALUES ('other', 'Lark', 'lark', '2026-01-01')").run();
  raw
    .prepare(
      "INSERT INTO runs (id, game_id, level_idx, daily_key, owner_id, metric, seed, inputs, replay, created_at) VALUES ('r1', 'pebble-pop', 0, ?, 'other', ?, 1, 1, '[]', '2026-01-01')",
    )
    .run(today, first.vars.score + 1);

  // Played again, the play is sent by itself: the name is known. The same score keeps its place, behind the other.
  await page.locator(".gs-overlay").getByRole("button", { name: "Play again", exact: true }).click();
  await expect(player).not.toHaveAttribute("data-rank");
  const second = await playOut(page);
  expect(second.vars.score).toBe(first.vars.score);
  await expect(board.locator(".gs-board-note")).toHaveText("#2 of 2 today · #1 of 1 all time");
  await expect(board.locator(".gs-name")).toHaveCount(0);
  await expect(board.locator(".gs-top-row")).toHaveText([`1Lark${first.vars.score + 1}`, `2Rozu${first.vars.score}`]);
  expect(sent[1]).toMatchObject({ status: 201, body: { daily: { improved: false } } });

  // The site out of reach for a moment: the play is not lost. It is sent again from where it stands.
  let down = true;
  await page.route(/\/api\/scores$/, (route) => (down ? route.abort() : route.fallback()));
  await page.locator(".gs-overlay").getByRole("button", { name: "Play again", exact: true }).click();
  await playOut(page);
  await expect(board.locator(".gs-board-note")).toHaveText("The board could not be reached.");
  down = false;
  await board.getByRole("button", { name: "Try again" }).click();
  await expect(board.locator(".gs-board-note")).toHaveText("#2 of 2 today · #1 of 1 all time");
  await expect(board.getByRole("button", { name: "Try again" })).toHaveCount(0);
  expect(sent).toHaveLength(3);

  // A score claimed without its play is not taken, from this page or any other.
  const lied = await page.evaluate(
    async ([date, held]) => {
      const response = await fetch("/api/scores", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${held}` },
        body: JSON.stringify({ game: "pebble-pop", daily: date, score: 99999, log: [{ type: "input.select", cell: { x: 0, y: 0 } }] }),
      });
      return response.status;
    },
    [today, key!],
  );
  expect(lied).toBe(422);

  // A free play is on the board of all time, with the seed it was dealt from.
  await page.locator(".gs-overlay").getByRole("button", { name: "Play again", exact: true }).click();
  await page.locator(".gs-daily").click();
  expect((await summary(page)).daily).toBeUndefined();
  const free = await playOut(page);
  await expect(board.locator(".gs-board-title")).toHaveText("All-time board");
  await expect(board.locator(".gs-board-note")).toHaveText("#1 of 1 all time");
  const kept = raw.prepare("SELECT metric, seed FROM runs WHERE daily_key = '' AND owner_id != 'other'").get() as { metric: number; seed: number };
  expect(kept.metric).toBe(Math.max(first.vars.score, free.vars.score));
});

/** A site with signing in. Signed in or not is the cookie of a term: here the test stands where the browser's cookie jar would. */
async function signing(page: Page) {
  await site(page);
  env.X_CLIENT_ID = "client-id";
  const raw = (env.SCORES as ReturnType<typeof database>).raw;
  const token = "s".repeat(40);
  const jar = { cookie: false };
  await page.route(/\/api\//, async (route) => {
    const request = route.request();
    const body = request.postData();
    const headers = { ...request.headers(), ...(jar.cookie ? { cookie: `__Host-mg_session=${token}` } : {}) };
    const response = await handle(new Request(request.url(), { method: request.method(), headers, ...(body === null ? {} : { body }) }), env);
    const text = await response.text();
    if (request.method() === "POST") sent.push({ status: response.status, body: JSON.parse(text) });
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: text });
  });
  /** They sign in (the way to X and back is the service's own test). */
  const signIn = async () => {
    const at = new Date().toISOString();
    raw
      .prepare("INSERT INTO users (id, handle, handle_lower, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run("user000000000001", "hazel_x", "hazel_x", "Hazel", at, at);
    const hash = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))).toString("hex");
    raw.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)").run(hash, "user000000000001", 4_102_444_800, at);
    jar.cookie = true;
  };
  return { raw, jar, signIn };
}
// Whole plays, several to a test: minutes each on a runner that draws without a graphics card. They are run here
// (`yarn e2e`, `yarn run check`) and left out of CI, which confirms with the shorter ones (playwright.config.ts).
const LONG = { tag: "@long" };
// What the board shows once the site has answered a play: a loaded machine takes its time over playing it again.
const SLOW = { timeout: 60_000 };

test(
  "Pebble Pop: where the site has signing in, a score is put on the board by signing in, and the way back is to the game that is open",
  LONG,
  async ({ page }) => {
    test.setTimeout(180_000);
    await signing(page);
    await page.goto("/?seed=7#pebble-pop");
    await playOut(page);
    const board = page.locator(".gs-overlay .gs-board");
    // Not signed in: no name to type — the way in, and back to this very board afterwards.
    await expect(board.locator(".gs-signin")).toHaveText("Sign in with X", SLOW);
    await expect(board.locator(".gs-name")).toHaveCount(0);
    await expect(board.locator(".gs-signin")).toHaveAttribute("href", "/api/auth/x/start?next=%2F%3Fseed%3D7%23pebble-pop");
    expect(sent).toHaveLength(0);
    // Another game opened from the list, with no page loaded anew: the way back is to that game.
    await page.locator(".gs-back").click();
    await page.locator("#games button", { hasText: "Grove Doubles" }).click();
    await expect(page.locator(".gs-title")).toHaveText("Grove Doubles");
    for (let n = 0; n < 400 && (await summary(page)).outcome === null; n++)
      await page.keyboard.press(["ArrowLeft", "ArrowDown", "ArrowRight", "ArrowUp"][n % 4]!);
    expect((await summary(page)).outcome?.result).toBe("end");
    await expect(board.locator(".gs-signin")).toHaveAttribute("href", "/api/auth/x/start?next=%2F%3Fseed%3D7%23grove-doubles", SLOW);
  },
);

test("Pebble Pop: somebody signed in stands under their handle with no name asked, and the way out is on the board", LONG, async ({ page }) => {
  test.setTimeout(180_000);
  const { raw, jar, signIn } = await signing(page);
  await signIn();
  await page.goto("/?seed=7#pebble-pop");
  const end = await playOut(page);
  const board = page.locator(".gs-overlay .gs-board");
  await expect(board.locator(".gs-board-note")).toHaveText("#1 of 1 all time", SLOW);
  await expect(board.locator(".gs-name")).toHaveCount(0);
  await expect(board.locator(".gs-signin")).toHaveCount(0);
  await expect(board.locator(".gs-top-row.gs-you")).toHaveText(`1@hazel_x${end.vars.score}`);
  await expect(board.locator("a.gs-top-name")).toHaveAttribute("href", "https://x.com/hazel_x");
  expect(sent).toEqual([{ status: 201, body: expect.objectContaining({ name: "@hazel_x", score: end.vars.score }) }]);
  // No key is told or kept for them.
  expect(sent[0]!.body.key).toBeUndefined();
  expect(await page.evaluate(() => window.localStorage.getItem("mulmogames.key"))).toBeNull();
  expect(raw.prepare("SELECT owner_id FROM players").all()).toEqual([{ owner_id: "u:user000000000001" }]);

  // The way out is on the board too. While the site cannot be reached they are still signed in, and it says so.
  await page.route(/\/api\/auth\/logout/, (route) => route.abort());
  await board.locator(".gs-signout").click();
  await expect(board.locator(".gs-signout")).toHaveText("Sign out (try again)");
  await page.unroute(/\/api\/auth\/logout/);
  // Reached: the term ends, and the score stays.
  await board.locator(".gs-signout").click();
  await expect(board.locator(".gs-signout")).toHaveCount(0);
  jar.cookie = false;
  expect(raw.prepare("SELECT COUNT(*) AS n FROM sessions").get()).toEqual({ n: 0 });
  expect(raw.prepare("SELECT COUNT(*) AS n FROM runs").get()).toEqual({ n: 1 });
  // (That the next play then asks who it is afresh is the next test's: a second whole play here made this one too
  // long for a loaded machine.)
});

test("Pebble Pop: signed out somewhere else, the next play is not stuck: the board asks who it is", LONG, async ({ page }) => {
  // Two whole plays: on a runner that draws without a graphics card each takes over a minute.
  test.setTimeout(420_000);
  const { raw, jar, signIn } = await signing(page);
  await signIn();
  await page.goto("/?seed=7#pebble-pop");
  await playOut(page);
  const board = page.locator(".gs-overlay .gs-board");
  await expect(board.locator(".gs-top-row.gs-you")).toContainText("@hazel_x", SLOW);
  // Another tab signs out while this page still takes them to be signed in.
  jar.cookie = false;
  await page.keyboard.press("r");
  await playOut(page);
  await expect(board.locator(".gs-signin")).toHaveText("Sign in with X", SLOW);
  await expect(board.locator(".gs-name")).toHaveCount(0);
  await expect(board.locator(".gs-board-note")).toHaveText("Sign in to put your scores on the board:");
  await expect(board.locator(".gs-signin")).toBeVisible(SLOW);
  await expect(board.locator(".gs-signout")).toHaveCount(0);
  expect(raw.prepare("SELECT COUNT(*) AS n FROM runs").get()).toEqual({ n: 1 });
});

// Neither a site that says it keeps none, nor a build served with no service at all.
for (const [what, answered] of [
  ["a site that keeps no boards", true],
  ["a build served without the service", false],
] as const)
  test(`Pebble Pop: on ${what} the play ends as it always did`, async ({ page }) => {
    test.setTimeout(180_000);
    if (answered) await page.route(/\/api\/scores\//, (route) => route.fulfill({ json: { kept: false } }));
    await page.goto("/?seed=7#pebble-pop");
    await playOut(page);
    await expect(page.locator(".gs-overlay .gs-best")).toBeVisible();
    await expect(page.locator(".gs-board")).toHaveCount(0);
  });
