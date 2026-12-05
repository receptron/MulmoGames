// Saltmarsh Patience in a real browser: cards are dragged with the mouse from pile to pile. The same engine runs
// here beside the page, on the level's set deal, so the test knows which card lies where, which drops the rules
// take and which they refuse — and that the page agrees after every one of them.
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { carriedOf, dispatch, loadGame, loadLevel, posOf, startLevel, type Cell, type Entity, type GameEvent, type GameState } from "../src/index.ts";
import { playPatience } from "../tests/bots-saltmarsh-patience.ts";

type Summary = {
  level: number;
  vars: Record<string, unknown>;
  outcome: { result: string } | null;
  width: number;
  height: number;
  drops: { type: string; x: number; y: number }[];
};

const summary = async (page: Page): Promise<Summary> => JSON.parse((await page.locator(".gs-player").getAttribute("data-state")) ?? "null");

const read = (path: string): unknown => JSON.parse(readFileSync(join(process.cwd(), "games", "saltmarsh-patience", path), "utf8"));
const game = loadGame(read("game.json"));
const first = loadLevel(game, read("levels/01.json"));
const NAMES = { card: "card", pile: "pile", order: "n", face: "value", slot: "slot", alike: "kind", home: "home", grip: 0.6 };

type Fit = { state: Summary; at: (place: Cell) => [number, number]; cell: number };

/**
 * The page as it is now, read in one go: its summary, and where a place of the table is in page pixels — in the
 * units of `pos`, so between cells too. That is the inverse of the renderer's camera fit.
 */
async function fit(page: Page): Promise<Fit> {
  const [state, box] = await page.evaluate(() => {
    const rect = document.querySelector(".gs-canvas")!.getBoundingClientRect();
    const text = document.querySelector<HTMLElement>(".gs-player")!.dataset.state!;
    return [text, { x: rect.left, y: rect.top, width: rect.width, height: rect.height }] as const;
  });
  const summary = JSON.parse(state) as Summary;
  const { width, height } = summary;
  const scale = Math.max((width + 1.2) / box.width, (height + 1.2) / box.height);
  return {
    state: summary,
    at: (place) => [box.x + box.width / 2 + (place.x + 0.5 - width / 2) / scale, box.y + box.height / 2 + (place.y + 0.5 - height / 2) / scale],
    cell: 1 / scale,
  };
}

/** The colour the canvas shows at a place of the page, read in the frame it was drawn. */
const colourAt = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([px, py]) =>
      new Promise<[number, number, number]>((resolve) => {
        requestAnimationFrame(() => {
          const source = document.querySelector<HTMLCanvasElement>(".gs-canvas")!;
          const rect = source.getBoundingClientRect();
          const copy = document.createElement("canvas");
          copy.width = source.width;
          copy.height = source.height;
          const context = copy.getContext("2d")!;
          context.drawImage(source, 0, 0);
          const at = [Math.round(((px! - rect.left) / rect.width) * source.width), Math.round(((py! - rect.top) / rect.height) * source.height)];
          const { data } = context.getImageData(at[0]!, at[1]!, 1, 1);
          resolve([data[0]!, data[1]!, data[2]!]);
        });
      }),
    [x, y],
  );
/** The paper of a card, as against the dark water of the table. */
const paper = ([r, g, b]: [number, number, number]) => r > 200 && g > 200 && b > 180;

/** Presses on one place of the table and lets go on another, moving in steps as a hand does. */
async function drag(page: Page, from: Cell, to: Cell, onTheWay?: (at: [number, number]) => Promise<void>): Promise<void> {
  const { at } = await fit(page);
  const [fx, fy] = at(from);
  const [tx, ty] = at(to);
  await page.mouse.move(fx, fy);
  await page.mouse.down();
  await page.mouse.move((fx + tx) / 2, (fy + ty) / 2, { steps: 4 });
  await page.mouse.move(tx, ty, { steps: 4 });
  if (onTheWay) await onTheWay([tx, ty]);
  await page.mouse.up();
}

async function open(page: Page): Promise<void> {
  await page.goto("/#saltmarsh-patience");
  await expect(page.locator(".gs-title")).toHaveText("Saltmarsh Patience");
  await expect(page.locator(".gs-player")).toHaveAttribute("data-state", /"sheets":\["cards"\]/);
}

/** The page shows what the engine beside it says: the counts, and every card where it belongs. */
async function agrees(page: Page, state: GameState, when: string): Promise<void> {
  await expect.poll(async () => (await summary(page)).vars, { timeout: 10000, message: when }).toEqual(state.vars);
  const cards = state.entities.filter((e) => e.type === "card");
  const seen = await fit(page);
  expect(seen.state.drops).toHaveLength(cards.length);
  for (const [i, card] of cards.entries()) {
    const [x, y] = seen.at(posOf(card)!);
    expect(Math.hypot(seen.state.drops[i]!.x - x, seen.state.drops[i]!.y - y), `${when}: card ${i} is where the state has it`).toBeLessThan(1.5);
  }
}

let problems: string[];
test.beforeEach(({ page }) => {
  problems = [];
  page.on("pageerror", (error) => problems.push(`uncaught: ${error.message}`));
  page.on("console", (message) => {
    if (message.text().includes("GL Driver Message")) return;
    if (message.type() === "error" || message.type() === "warning") problems.push(`${message.type()}: ${message.text()}`);
  });
});
test.afterEach(() => expect(problems, "the page reported problems").toEqual([]));

test("Saltmarsh Patience: a card and a whole run are dragged between piles, a refused drop puts them back, and the deal is won by hand", async ({ page }) => {
  test.setTimeout(90_000);
  await open(page);
  let state = startLevel(game, first);
  await agrees(page, state, "dealt");
  await expect(page.locator(".gs-player .gs-chip").first()).toHaveText(/Home\s*0 \/ 26/);
  const { cell } = await fit(page);
  const cards = (s: GameState): Entity[] => s.entities.filter((e) => e.type === "card");
  const grip = (card: Entity): Cell => ({ x: posOf(card)!.x, y: posOf(card)!.y - NAMES.grip });

  // A drop the rules refuse: the first card that may be picked up, let go at the foot of a creek that will not have it.
  const refused = cards(state)
    .filter((card) => carriedOf(game, state, card.id).length > 0)
    .flatMap((card) => [0, 1, 2, 3, 4].map((creek) => ({ type: "input.drop", from: grip(card), to: { x: creek, y: 6.9 } })))
    .find((input) => input.from.x !== input.to.x && !dispatch(game, state, input).changed)!;
  const before = await summary(page);
  await drag(page, refused.from, refused.to, async ([x, y]) => {
    // On the way the card is under the pointer, not where it lay — and the state has not heard of it.
    expect(paper(await colourAt(page, x + 0.34 * cell, y)), "the card follows the pointer").toBe(true);
    expect((await summary(page)).drops).toEqual(before.drops);
  });
  // Let go, it glides back to where it lay: the water at the foot of the creek is open again.
  const [rx, ry] = (await fit(page)).at(refused.to);
  await expect.poll(async () => paper(await colourAt(page, rx + 0.34 * cell, ry))).toBe(false);
  expect(await summary(page)).toEqual(before);

  // A card that may not be picked up — something lies on it that does not follow it — stays where it is.
  const stuck = cards(state).find((card) => carriedOf(game, state, card.id).length === 0 && Number(card.c.pile) < 100)!;
  await drag(page, grip(stuck), { x: 2, y: 6.6 }, async ([x, y]) => {
    expect(paper(await colourAt(page, x + 0.34 * cell, y)), "nothing was picked up").toBe(false);
  });
  expect(await summary(page)).toEqual(before);

  // Now the whole deal, by the line the bot found — every move of it a real drag (or, for a card going home, a tap).
  const line = playPatience(game, state, NAMES);
  let runs = 0;
  let taps = 0;
  let undone = false;
  for (const [i, input] of (line as (GameEvent & { from: Cell; to: Cell })[]).entries()) {
    let how = "a drag";
    const head = cards(state).find((card) => posOf(card)!.x === input.from.x && Math.abs(posOf(card)!.y - NAMES.grip - input.from.y) < 1e-9)!;
    const carried = carriedOf(game, state, head.id);
    const next = dispatch(game, state, input).state;
    const tapped = dispatch(game, state, { type: "input.select", cell: posOf(head)! });
    if (tapped.changed && JSON.stringify(tapped.state) === JSON.stringify(next)) {
      // Where a tap does the same — home, or onto the one card that takes it — a tap it is, on the strip of the card that shows.
      const [x, y] = (await fit(page)).at(grip(head));
      await page.mouse.click(x, y);
      taps++;
      how = "a tap";
    } else if (carried.length > 1 && runs === 0) {
      // A run: taken by its highest card, and every card on it travels along. Held over the open water at the foot of
      // the table, the last card of the run is under the pointer as far below as it lay below the first.
      const last = state.entities.find((e) => e.id === carried.at(-1))!;
      const below = (posOf(last)!.y - input.from.y) * cell;
      const water: Cell = { x: input.from.x, y: 6.9 - (posOf(last)!.y - input.from.y) };
      const [wx, wy] = (await fit(page)).at(water);
      expect(paper(await colourAt(page, wx - 0.34 * cell, wy + below)), "open water before the run is held there").toBe(false);
      await drag(page, input.from, water, async ([x, y]) => {
        expect(paper(await colourAt(page, x + 0.34 * cell, y)), "the first card of the run follows the pointer").toBe(true);
        expect(paper(await colourAt(page, x - 0.34 * cell, y + below)), "and so does the last").toBe(true);
        await page.mouse.move(...(await fit(page)).at(input.to), { steps: 6 });
      });
      runs++;
      how = "a run held over the water";
    } else {
      if (carried.length > 1) runs++;
      await drag(page, input.from, input.to);
    }
    await agrees(page, next, `move ${i + 1} (${how})`);
    if (!undone) {
      // Undo takes the move back, cards and all; then it is made again.
      await page.locator(".gs-button", { hasText: "Undo" }).first().click();
      await agrees(page, state, "undone");
      await drag(page, input.from, input.to);
      await agrees(page, next, "made again");
      undone = true;
    }
    state = next;
  }
  expect(runs, "the line moved runs of several cards").toBeGreaterThan(0);
  expect(taps, "and sent cards home by a tap").toBeGreaterThan(0);
  expect(state.outcome?.result).toBe("win");
  await expect(page.locator(".gs-overlay .gs-result")).toHaveText("Level complete");
  await expect(page.locator(".gs-overlay .gs-message")).toHaveText(`Every card is home, in ${String(state.vars.moves)} moves.`);
  expect((await summary(page)).outcome?.result).toBe("win");
});

test("Saltmarsh Patience: on a phone the table has the width of the screen, and a card is still dragged to its place", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await open(page);
  const state = startLevel(game, first);
  await agrees(page, state, "dealt");
  const canvas = (await page.locator(".gs-canvas").boundingBox())!;
  expect(canvas.width).toBe(390);
  const [input] = playPatience(game, state, NAMES) as (GameEvent & { from: Cell; to: Cell })[];
  await drag(page, input!.from, input!.to);
  await agrees(page, dispatch(game, state, input!).state, "the first move");
  // A later deal is dealt anew on every play: fifty-two cards, and nothing home that the page does not say.
  await page.locator(".gs-levels").selectOption("2");
  await expect.poll(async () => (await summary(page)).drops.length).toBe(52);
});
