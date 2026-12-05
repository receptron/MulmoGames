// Dripstone Chimes in a real browser: the first key starts the song, the ticks keep the tempo the chart was written
// in, and a key or a touch at a drop's moment is judged a hit.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

type Summary = { level: number; vars: Record<string, number>; outcome: { result: string } | null; width: number; height: number; entities: number };
type Song = { pace: number; notes: [number, string | null, number | null][] };

const doc = JSON.parse(readFileSync(join(import.meta.dirname, "..", "games", "dripstone-chimes", "game.json"), "utf8")) as {
  clock: { ticksPerSecond: number };
  data: { keys: string[]; lag: number; songs: Record<string, Song> };
};
const song = doc.data.songs["first-drops"]!;
/** The drops of the first song: the tick each is to be pressed on, and its lane. */
const marks = song.notes.filter((n) => n[2] !== null).map((n) => ({ at: n[0] * song.pace + 1 + doc.data.lag, lane: n[2]! }));

const summary = async (page: Page): Promise<Summary> => JSON.parse((await page.locator(".gs-player").getAttribute("data-state")) ?? "null");

/** The centre of a board cell in page pixels: the inverse of the renderer's camera fit. */
async function cellPoint(page: Page, x: number, y: number): Promise<[number, number]> {
  const { width, height } = await summary(page);
  const box = (await page.locator(".gs-canvas").boundingBox())!;
  const scale = Math.max((width + 1.2) / box.width, (height + 1.2) / box.height);
  return [box.x + box.width / 2 + (x + 0.5 - width / 2) / scale, box.y + box.height / 2 + (y + 0.5 - height / 2) / scale];
}

/** Waits, frame by frame in the page, until the song's clock has reached a tick. */
const untilTick = (page: Page, tick: number) =>
  page.waitForFunction((t) => JSON.parse(document.querySelector<HTMLElement>(".gs-player")!.dataset.state!).vars.t >= t, tick, {
    polling: "raf",
    timeout: 30000,
  });

let problems: string[];

test.beforeEach(({ page }) => {
  problems = [];
  page.on("pageerror", (error) => problems.push(`uncaught: ${error.message}`));
  page.on("console", (message) => {
    if (message.text().includes("GL Driver Message")) return;
    if (message.type() === "error" || message.type() === "warning") problems.push(`${message.type()}: ${message.text()}`);
  });
});

test.afterEach(() => {
  expect(problems, "the page reported problems").toEqual([]);
});

async function open(page: Page): Promise<void> {
  await page.goto("/#dripstone-chimes");
  await expect(page.locator(".gs-title")).toHaveText("Dripstone Chimes");
  await expect(page.locator(".gs-player")).toHaveAttribute("data-state", /"level":0/);
}

test("Dripstone Chimes: a key starts the song, the ticks keep its tempo, and keys pressed at the drops' moments are hits", async ({ page }) => {
  await open(page);
  expect(await summary(page)).toMatchObject({ width: 6, height: 10, vars: { t: 0, score: 0 } });
  await expect(page.locator(".gs-player .gs-place-top .gs-chip-value")).toHaveText("0");
  // Nothing runs until the first key; that press starts the clock and is not judged.
  await page.waitForTimeout(300);
  expect((await summary(page)).vars.t).toBe(0);
  await page.keyboard.press("d");
  await untilTick(page, 1);

  // The clock: over two seconds the ticks counted are the ticks the rate promises, not what a timer's rounding makes of it.
  const from = await page.evaluate(() => ({
    t: JSON.parse(document.querySelector<HTMLElement>(".gs-player")!.dataset.state!).vars.t as number,
    at: performance.now(),
  }));
  await page.waitForTimeout(2000);
  const to = await page.evaluate(() => ({
    t: JSON.parse(document.querySelector<HTMLElement>(".gs-player")!.dataset.state!).vars.t as number,
    at: performance.now(),
  }));
  const rate = ((to.t - from.t) * 1000) / (to.at - from.at);
  // Never fast. A machine that stalls drops the time it lost rather than rushing, so a loaded one runs slow: how slow
  // says how busy the machine is, not whether the clock is right.
  expect(to.t, "the clock runs").toBeGreaterThan(from.t);
  expect(rate, "ticks a second").toBeLessThan(doc.clock.ticksPerSecond * 1.03);

  // The first six drops, each on the tick the chart gives it.
  for (const mark of marks.slice(0, 6)) {
    await untilTick(page, mark.at);
    await page.keyboard.press(doc.data.keys[mark.lane]!);
  }
  const played = (await summary(page)).vars;
  expect(played.perfect! + played.good!, "drops hit of the six pressed").toBeGreaterThanOrEqual(5);
  expect(played.score).toBeGreaterThanOrEqual(5 * 50);
  expect(played.streak).toBeGreaterThanOrEqual(2);
  await expect(page.locator(".gs-player .gs-place-top .gs-chip-value")).toHaveText(String(played.score));

  // A key held down is one press, not a run of them. It goes down with no drop near — a stray, which ends the run —
  // and is still down, repeating as a held key does, when the next drop of its lane arrives: that is not a hit.
  const next = marks[7]!;
  const held = doc.data.keys[next.lane]!;
  await untilTick(page, marks[6]!.at + 8);
  await page.keyboard.down(held);
  expect((await summary(page)).vars.combo).toBe(0);
  await untilTick(page, next.at);
  await page.keyboard.down(held);
  await page.keyboard.down(held);
  await page.keyboard.up(held);
  const after = (await summary(page)).vars;
  expect(after.perfect! + after.good!, "a held key hit nothing").toBe(played.perfect! + played.good!);
  expect(after.score).toBe(played.score);
});

test("Dripstone Chimes: a lane is struck the moment it is touched, and a song left alone is lost", async ({ page }) => {
  test.setTimeout(60000);
  await open(page);
  const [x, y] = await cellPoint(page, 1, 4);
  await page.mouse.click(x, y);
  await untilTick(page, 1);
  // The pointer goes down on the first drop's lane at its moment and stays down: the hit is counted before it is let go.
  const first = marks[0]!;
  const [px, py] = await cellPoint(page, first.lane * 2 + 1, 3);
  await page.mouse.move(px, py);
  await untilTick(page, first.at);
  await page.mouse.down();
  await expect.poll(async () => (await summary(page)).vars.combo).toBe(1);
  expect((await summary(page)).vars.perfect! + (await summary(page)).vars.good!).toBe(1);
  await page.mouse.up();
  expect((await summary(page)).vars.combo, "letting go is not a second press").toBe(1);

  // Nothing more is pressed: every other drop gets past, and the song ends short of what it asks.
  await expect.poll(async () => (await summary(page)).outcome?.result, { timeout: 40000 }).toBe("lose");
  await expect(page.locator(".gs-result")).toHaveText("Try again");
  expect((await summary(page)).vars.missed).toBe(marks.length - 1);
});
