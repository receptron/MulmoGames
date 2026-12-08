// The board of the day (Pebble Pop): the same beach for everyone on a day, the day's best kept apart, and the result
// handed on as a few lines. The day is the page's clock, held still here; the seed is worked out as the page does.
import { expect, test, type Page } from "@playwright/test";
import { dailySeed } from "../src/daily.ts";

type Summary = {
  level: number;
  vars: Record<string, number>;
  outcome: { result: string } | null;
  seed?: number;
  daily?: string;
  dailyNumber?: number;
  width: number;
  height: number;
};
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

test("Pebble Pop: the board of the day is the same beach all day, its best is the day's, and the result is handed on", async ({ page, context }) => {
  test.setTimeout(120_000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.clock.setFixedTime(new Date("2026-12-08T10:00:00Z"));
  await page.goto("/?daily#pebble-pop");
  const player = page.locator(".gs-player");
  await expect(player).toHaveAttribute("data-state", /"daily":"2026-12-08"/);
  const seed = dailySeed("pebble-pop", "2026-12-08");
  expect(await summary(page)).toMatchObject({ level: 0, daily: "2026-12-08", dailyNumber: 8, seed, vars: { score: 0 } });
  await expect(page.locator(".gs-daily")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".gs-levels")).toBeHidden();

  const end = await playOut(page);
  const overlay = page.locator(".gs-overlay");
  await expect(overlay).toContainText("Daily #8");
  await expect(overlay.locator(".gs-best")).toHaveText(new RegExp(`^Today's (new )?best: ${end.vars.score}$`));
  // What is handed on: the game and the day, the game's own line, and where today's board is found.
  const told = await player.getAttribute("data-share");
  expect(told!.split("\n")).toEqual([
    "Pebble Pop — Daily #8",
    expect.stringMatching(new RegExp(`^${end.vars.score} points — `)),
    expect.stringMatching(/\/\?daily#pebble-pop$/),
  ]);
  await overlay.getByRole("button", { name: "Share result" }).click();
  await expect(overlay.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(told);

  // Played again, it is the same beach: the day's board, not a new deal.
  await overlay.getByRole("button", { name: "Play again" }).click();
  expect(await summary(page)).toMatchObject({ daily: "2026-12-08", seed, vars: { score: 0 }, outcome: null });
  await expect(player).not.toHaveAttribute("data-share");

  // Off, the play is free again: the levels are back, and the deal is by chance.
  await page.locator(".gs-daily").click();
  await expect(page.locator(".gs-daily")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".gs-levels")).toBeVisible();
  expect((await summary(page)).daily).toBeUndefined();
  // The next day it is another beach, and the day's best starts over.
  await page.clock.setFixedTime(new Date("2026-12-09T00:00:05Z"));
  await page.locator(".gs-daily").click();
  expect(await summary(page)).toMatchObject({ daily: "2026-12-09", dailyNumber: 9, seed: dailySeed("pebble-pop", "2026-12-09") });
});

test("a free play is handed on with the seed of its beach, and the address deals the same one", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/?seed=5&level=2#pebble-pop");
  const player = page.locator(".gs-player");
  await expect(player).toHaveAttribute("data-state", /"level":1/);
  expect(await summary(page)).toMatchObject({ level: 1, seed: 5 });
  await expect(page.locator(".gs-daily")).toHaveAttribute("aria-pressed", "false");
  const end = await playOut(page);
  const told = (await player.getAttribute("data-share"))!.split("\n");
  expect(told[0]).toBe("Pebble Pop — Handful");
  expect(told[1]).toMatch(new RegExp(`^${end.vars.score} points — `));
  expect(told[2]).toMatch(/\/\?seed=5&level=2#pebble-pop$/);
});

test("a game without a board of the day has no Daily button", async ({ page }) => {
  await page.goto("/#lantern-keeper");
  await expect(page.locator(".gs-player")).toBeVisible();
  await expect(page.locator(".gs-daily")).toHaveCount(0);
});

test("Grove Doubles: the grove of the day brings its stones the same way for everyone, and a free play another way", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-08T10:00:00Z"));
  const slid = async (address: string) => {
    await page.goto(address);
    await page.reload();
    await expect(page.locator(".gs-player")).toBeVisible();
    // Each slide is seen to have been made before the next key: a slide is shown step by step, and a key pressed
    // while one is still being shown would be read before it counted.
    for (const [at, key] of ["ArrowLeft", "ArrowDown", "ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"].entries()) {
      await page.keyboard.press(key);
      await expect.poll(async () => (await summary(page)).vars.moves, { timeout: 15_000 }).toBe(at + 1);
    }
    return summary(page);
  };
  const day = await slid("/?daily#grove-doubles");
  expect(day).toMatchObject({ daily: "2026-12-08", dailyNumber: 8, seed: dailySeed("grove-doubles", "2026-12-08") });
  // The same slides on the same day: the same stones, the same score.
  expect((await slid("/?daily#grove-doubles")).vars).toEqual(day.vars);
  await expect(page.locator(".gs-daily")).toHaveAttribute("aria-pressed", "true");
  const free = await slid("/?seed=5#grove-doubles");
  expect(free).toMatchObject({ seed: 5 });
  expect(free.daily).toBeUndefined();
});
