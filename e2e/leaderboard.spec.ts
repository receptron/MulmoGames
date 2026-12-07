// The boards of scores (Pebble Pop), in a real browser. The site's service is run here in the test itself, with
// SQLite to keep things in: the page sends the play it saw, the service plays it again, and the page shows the place.
import { expect, test, type Page } from "@playwright/test";
import { handle, type Env } from "../share/api.ts";
import { ranked } from "../share/ranked.ts";
import { database } from "../tests/sqlite.ts";

type Summary = { vars: { score: number }; outcome: { result: string } | null; seed?: number; daily?: string; width: number; height: number };
const summary = async (page: Page): Promise<Summary> => JSON.parse((await page.locator(".gs-player").getAttribute("data-state")) ?? "null");

/** The centre of a board cell in page pixels: the inverse of the renderer's camera fit. */
async function cellPoint(page: Page, x: number, y: number): Promise<[number, number]> {
  const { width, height } = await summary(page);
  const box = (await page.locator(".gs-canvas").boundingBox())!;
  const scale = Math.max((width + 1.2) / box.width, (height + 1.2) / box.height);
  return [box.x + box.width / 2 + (x + 0.5 - width / 2) / scale, box.y + box.height / 2 + (y + 0.5 - height / 2) / scale];
}

/** Clicks every cell, from the bottom up, until no cluster is left. */
async function playOut(page: Page): Promise<Summary> {
  const over = async () => (await summary(page)).outcome !== null;
  const { width, height } = await summary(page);
  const points: [number, number][] = [];
  for (let y = height - 1; y >= 0; y--) for (let x = 0; x < width; x++) points.push(await cellPoint(page, x, y));
  for (let pass = 0; pass < 12 && !(await over()); pass++) for (const point of points) if (!(await over())) await page.mouse.click(...point);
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

test("Pebble Pop: on a site with no boards the play ends as it always did", async ({ page }) => {
  test.setTimeout(120_000);
  // Neither a site that says it keeps none, nor a build served with no service at all (the second play here).
  await page.route(/\/api\/scores\//, (route) => route.fulfill({ json: { kept: false } }));
  await page.goto("/?seed=7#pebble-pop");
  await playOut(page);
  await expect(page.locator(".gs-overlay .gs-best")).toBeVisible();
  await expect(page.locator(".gs-board")).toHaveCount(0);
  await page.unroute(/\/api\/scores\//);
  await page.goto("/?seed=8#pebble-pop");
  await page.reload();
  await playOut(page);
  await expect(page.locator(".gs-overlay .gs-best")).toBeVisible();
  await expect(page.locator(".gs-board")).toHaveCount(0);
});
