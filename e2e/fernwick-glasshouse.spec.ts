// Fernwick Glasshouse in a real browser. Its prices come from a seed the page picks, so nobody knows the season
// ahead: the page says which seed it took (`seed` in data-state), the bot that keeps shop plans the season for that
// seed without the page, and every input of its plan then goes to the page as a real click on a list or a real key.
// At the end the page and the play run beside it must agree, coin for coin.
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { dispatch, loadGame, loadLevel, startLevel, type Game, type GameEvent } from "../src/index.ts";
import { fernwick, keepShop } from "../tests/bots-fernwick-glasshouse.ts";

type Summary = { level: number; messages: number; vars: Record<string, unknown>; outcome: { result: string } | null; entities: number; seed?: number };

const read = (path: string): unknown => JSON.parse(readFileSync(new URL(`../games/fernwick-glasshouse/${path}`, import.meta.url), "utf8"));
const game: Game = loadGame(read("game.json"));
const first = loadLevel(game, read("levels/01.json"));
const keys: Record<string, string> = { pick: "p", end: "Enter", repay: "l" };

const summary = async (page: Page): Promise<Summary> => JSON.parse((await page.locator(".gs-player").getAttribute("data-state")) ?? "null");
const entry = (page: Page, panel: string, text: string | RegExp) => page.locator(`.gs-player [data-panel="${panel}"] button`, { hasText: text });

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

test("Fernwick Glasshouse: what cannot be afforded is listed with its price and cannot be pressed; a season played by clicks ends as it does headlessly", async ({
  page,
}) => {
  await page.goto("/#fernwick-glasshouse");
  await expect(page.locator(".gs-title")).toHaveText("Fernwick Glasshouse");
  await expect(page.locator(".gs-player")).toHaveAttribute("data-state", /"messages":1/);
  // The brief is read first; nothing else is on offer until it is.
  await expect(page.locator(".gs-dialog")).toContainText("Two beds");
  await expect(page.locator(".gs-player [data-panel]")).toHaveCount(0);
  await page.locator(".gs-dialog").click();
  await expect.poll(async () => (await summary(page)).messages).toBe(0);
  const start = await summary(page);
  expect(start.vars).toMatchObject({ coins: 10, day: 1, tab: "grow" });
  await expect(page.locator(".gs-player")).toContainText("Coins10 / ");
  await expect(page.locator(".gs-player")).toContainText("Day1 of 12");

  // The workshop: every improvement is there with its price, and ten coins buy none of them.
  await entry(page, "tabs", "Workshop").click();
  await expect.poll(async () => (await summary(page)).vars.tab).toBe("shop");
  await expect(page.locator('.gs-player [data-panel="workshop"] button')).toHaveCount(6);
  const lamps = entry(page, "workshop", "Heat lamps");
  await expect(lamps).toContainText("80 coins");
  await expect(lamps).toBeVisible();
  await expect(lamps).toBeDisabled();
  await lamps.click({ force: true });
  expect((await summary(page)).vars).toMatchObject({ coins: 10, levels: [0, 0, 0, 0, 0, 0] });
  // Nothing is ripe: the button says so and is not to be pressed, by a finger or by its key.
  await expect(page.locator(".gs-player button", { hasText: "Pick 0 ripe" })).toBeDisabled();
  await page.keyboard.press("p");
  await entry(page, "tabs", "Grow").click();
  await expect.poll(async () => (await summary(page)).vars.tab).toBe("grow");
  const cress = entry(page, "seeds", "Cress");
  await expect(cress).toBeEnabled();
  await cress.click();
  await expect.poll(async () => (await summary(page)).vars.coins).toBe(8);
  expect(((await summary(page)).vars.beds as { crop: number }[])[0]).toMatchObject({ crop: 0, left: 1 });

  // The same season beside the page, from the seed the page took: the inputs so far, then the bot's plan from here.
  expect(start.seed).toBeDefined();
  const begun = startLevel(game, first, { seed: start.seed });
  const done: GameEvent[] = [
    { type: "input.confirm" },
    { type: "input.pick", panel: "tabs", index: 2 },
    { type: "input.pick", panel: "tabs", index: 0 },
    { type: "input.pick", panel: "seeds", index: 0 },
  ];
  let state = begun;
  for (const input of done) state = dispatch(game, state, input).state;
  expect((await summary(page)).vars).toEqual(state.vars);
  const plan = keepShop(game, state, fernwick);
  expect(plan.length).toBeGreaterThan(10);
  for (const input of plan) {
    const before = state;
    state = dispatch(game, state, input).state;
    if (input.type === "input.pick")
      await page
        .locator(`.gs-player [data-panel="${String(input.panel)}"] button`)
        .nth(Number(input.index))
        .click();
    else if (input.type === "input.button") await page.keyboard.press(keys[String(input.name)]!);
    else await page.locator(".gs-dialog").click();
    const reached = JSON.stringify(state.vars);
    if (reached !== JSON.stringify(before.vars)) await expect.poll(async () => JSON.stringify((await summary(page)).vars)).toBe(reached);
  }
  const end = await summary(page);
  expect(end.vars).toEqual(state.vars);
  expect(end.outcome?.result).toBe(state.outcome?.result);
  // The bot wins the first scenario on nearly every seed; when it does, the page says so.
  if (state.outcome?.result === "win") await expect(page.locator(".gs-overlay")).toContainText("coins in the till");
});

test("Fernwick Glasshouse on a phone: the lists are full lines under the thumb and nothing runs off the side", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  page.on("pageerror", (error) => problems.push(`uncaught: ${error.message}`));
  await page.goto("/#fernwick-glasshouse");
  await expect(page.locator(".gs-player")).toHaveAttribute("data-state", /"messages":1/);
  await page.locator(".gs-dialog").tap();
  await expect.poll(async () => (await summary(page)).messages).toBe(0);
  for (const tab of ["Grow", "Market", "Workshop"]) {
    await entry(page, "tabs", tab).tap();
    await expect(entry(page, "tabs", tab)).toContainText("●");
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${tab}: no sideways scroll`).toBeLessThanOrEqual(390);
    const list = page.locator(".gs-player .gs-panel-list button");
    for (const box of await list.evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect().toJSON() as { width: number; height: number; right: number }),
    )) {
      expect(box.width, `${tab}: an entry is a full line`).toBeGreaterThan(330);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.right).toBeLessThanOrEqual(390);
    }
    // Every button there is, tabs and actions too, lies inside the screen.
    for (const box of await page
      .locator(".gs-player .gs-stage button:visible")
      .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON() as { left: number; right: number; height: number }))) {
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(390);
      expect(box.height).toBeGreaterThanOrEqual(40);
    }
    // The picture of the glasshouse keeps room of its own above the lists. How much depends on the fonts of the
    // machine (the Workshop's six lines are taller on Linux, and leave the picture a strip): it is never gone.
    const canvas = (await page.locator(".gs-canvas").boundingBox())!;
    expect(canvas.height, `${tab}: the picture`).toBeGreaterThan(40);
  }
  await entry(page, "tabs", "Grow").tap();
  await entry(page, "seeds", "Cress").tap();
  await expect.poll(async () => (await summary(page)).vars.coins).toBe(8);
  await page.locator(".gs-player button", { hasText: "End day 1" }).tap();
  await expect.poll(async () => (await summary(page)).vars.day).toBe(2);
  await expect(page.locator(".gs-player button", { hasText: "Pick 1 ripe" })).toBeEnabled();
  await context.close();
});
