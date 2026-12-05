// Kiln Hollow in a real browser. Its floors are dug from a seed the page picks, so nobody knows the floor ahead:
// the page says which seed it took (`seed` in data-state), the same play is run here without the page, and the
// bot that explores under fog chooses each input from that — which then goes to the page as a real key, a real
// tap on the pad or a real click in the satchel. At the end the page and the play run beside it must agree.
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { dispatch, loadGame, loadLevel, posOf, startLevel, type Game, type GameEvent, type GameState } from "../src/index.ts";
import { delve, kilnHollow } from "../tests/bots-kiln-hollow.ts";

type Summary = {
  level: number;
  vars: Record<string, unknown>;
  outcome: { result: string } | null;
  width: number;
  height: number;
  entities: number;
  follow?: { x: number; y: number };
  seed?: number;
};

const read = (path: string): unknown => JSON.parse(readFileSync(new URL(`../games/kiln-hollow/${path}`, import.meta.url), "utf8"));
const game: Game = loadGame(read("game.json"));
const firstFloor = loadLevel(game, read("levels/01.json"));

const summary = async (page: Page): Promise<Summary> => JSON.parse((await page.locator(".gs-player").getAttribute("data-state")) ?? "null");
const hero = (state: GameState) => posOf(state.entities.find((e) => e.type === "hero")!);
const bag = (state: GameState) => state.vars.bag as string[];

/** How many different colours the WebGL canvas shows, read in the frame it was drawn. */
const coloursDrawn = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        requestAnimationFrame(() => {
          const source = document.querySelector<HTMLCanvasElement>(".gs-canvas")!;
          const copy = document.createElement("canvas");
          copy.width = source.width;
          copy.height = source.height;
          const context = copy.getContext("2d")!;
          context.drawImage(source, 0, 0);
          const { data } = context.getImageData(0, 0, copy.width, copy.height);
          const seen = new Set<number>();
          for (let i = 0; i < data.length; i += 4 * 97) seen.add((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!);
          resolve(seen.size);
        });
      }),
  );

/** What the bot would do next — except that it drinks as soon as it is hurt at all, so that the satchel is used on every floor. */
function next(state: GameState): GameEvent | undefined {
  const kinds = [...new Set(bag(state))];
  if (Number(state.vars.hp) < Number(state.vars.maxHp) && kinds.includes("tonic")) return { type: "input.pick", panel: "bag", index: kinds.indexOf("tonic") };
  return delve(game, state, kilnHollow, 1)[0];
}

/** Opens the game and starts the same play beside the page, from the seed the page says it took. */
async function begin(page: Page): Promise<GameState> {
  // The page's own randomness in a fixed order, so that the test plays the same floor every time it runs:
  // one on which the apprentice is hurt and finds a tonic (another start would do, if the floor it gives has both).
  // (The start is 11 since the renderer makes more shapes as it loads, each of which draws a number: see CLAUDE.md.)
  await page.addInitScript(() => {
    let n = 11;
    Math.random = () => {
      n = (Math.imul(n, 1103515245) + 12345) >>> 0;
      return n / 4294967296;
    };
  });
  await page.goto("/#kiln-hollow");
  await expect(page.locator(".gs-title")).toHaveText("Kiln Hollow");
  await expect(page.locator(".gs-player")).toHaveAttribute("data-state", /"seed":-?\d+/);
  const shown = await summary(page);
  const state = startLevel(game, firstFloor, { seed: shown.seed! });
  expect(shown.follow, "the page dug the floor this seed digs").toEqual(hero(state));
  expect([shown.width, shown.height, shown.entities, shown.vars.seen]).toEqual([21, 17, state.entities.length, state.vars.seen]);
  return state;
}

/** Waits until the page has shown everything sent so far. */
const settled = (page: Page, state: GameState) =>
  expect.poll(async () => (await summary(page)).vars.turn, { message: "the page is as many turns on as the play beside it" }).toBe(state.vars.turn);

let problems: string[];
test.beforeEach(({ page }) => {
  problems = [];
  page.on("pageerror", (error) => problems.push(`uncaught: ${error.message}`));
  page.on("console", (message) => {
    if (message.text().includes("GL Driver Message")) return;
    if (message.type() === "error" || message.type() === "warning") problems.push(`${message.type()}: ${message.text()}`);
  });
  page.on("response", (response) => {
    if (response.status() >= 400) problems.push(`${response.status()}: ${response.url()}`);
  });
});
test.afterEach(() => {
  expect(problems, "the page reported problems").toEqual([]);
});

test("Kiln Hollow: a floor is dug from the page's seed, explored under fog by the arrow keys, and left by its hatch", async ({ page }) => {
  // Some dozens of real key presses, each a turn the page works out and draws: quick alone, slow beside every other test.
  test.setTimeout(120_000);
  let state = await begin(page);
  expect(await coloursDrawn(page), "walls, floor, the apprentice and the dark are drawn").toBeGreaterThan(4);
  await expect(page.locator(".gs-player")).toContainText("Health");
  await expect(page.locator(".gs-player")).toContainText(`${state.vars.hp} / ${state.vars.maxHp}`);
  await expect(page.locator(".gs-panel-item"), "nothing in the satchel yet").toHaveCount(0);
  const mappedAtStart = Number(state.vars.seen);
  let drinks = 0;
  let sent = 0;
  for (let input = next(state); input && !state.outcome && sent < 400; input = next(state), sent++) {
    if (input.type === "input.move") await page.keyboard.press(`Arrow${String(input.dir)[0]!.toUpperCase()}${String(input.dir).slice(1)}`);
    else {
      // A click in the satchel: the page must first have caught up with what was picked up.
      await settled(page, state);
      const item = page.locator('.gs-panel[data-panel="bag"] .gs-panel-item').nth(Number(input.index));
      await expect(item).toHaveText(/^Tonic ×\d$/);
      const before = Number(state.vars.hp);
      await item.click();
      drinks++;
      expect(Number(dispatch(game, state, input).state.vars.hp)).toBeGreaterThan(before);
    }
    state = dispatch(game, state, input).state;
  }
  expect(state.outcome?.result, "the bot beside the page reached the hatch with the key").toBe("win");
  expect(drinks, "this floor has the apprentice hurt and a tonic drunk").toBeGreaterThan(0);
  await expect(page.locator(".gs-overlay.gs-show")).toContainText("Down the hatch");
  const end = await summary(page);
  expect(end.outcome?.result).toBe("win");
  expect(end.vars).toEqual(state.vars);
  expect(end.follow).toEqual(hero(state));
  expect(Number(end.vars.seen), "the lamp showed more of the floor on the way").toBeGreaterThan(mappedAtStart);
  expect(bag(state)).toContain("key");
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });

  test("Kiln Hollow: the pad under the thumb steps and strikes, and starting over digs another floor", async ({ page }) => {
    test.setTimeout(120_000);
    let state = await begin(page);
    const first = (await summary(page)).seed;
    await expect(page.locator(".gs-pad")).toBeVisible();
    let sent = 0;
    for (
      let input = delve(game, state, kilnHollow, 1)[0];
      input?.type === "input.move" && !state.outcome && sent < 14;
      input = delve(game, state, kilnHollow, 1)[0], sent++
    ) {
      await page.locator(`.gs-pad-${String(input.dir)}`).tap();
      state = dispatch(game, state, input).state;
    }
    await settled(page, state);
    const shown = await summary(page);
    expect([shown.follow, shown.vars.hp, shown.vars.seen]).toEqual([hero(state), state.vars.hp, state.vars.seen]);
    expect(Number(shown.vars.turn)).toBeGreaterThan(0);
    // Nothing of the interface is off the screen.
    for (const part of [".gs-pad", ".gs-canvas"]) {
      const box = (await page.locator(part).boundingBox())!;
      expect(box.x, part).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, part).toBeLessThanOrEqual(390);
    }
    await page.getByRole("button", { name: "Restart" }).tap();
    await expect.poll(async () => (await summary(page)).vars.turn).toBe(0);
    expect((await summary(page)).seed, "another seed, another floor").not.toBe(first);
  });
});
