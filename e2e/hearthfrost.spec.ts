// Hearthfrost in a real browser: a click lands on the pane it was aimed at, the Frost — whose thinking is in the
// script — answers within the same input, Undo takes both back, and the keys play the same move.
import { expect, test, type Page } from "@playwright/test";

type Summary = { level: number; vars: Record<string, unknown>; outcome: { result: string } | null; width: number; height: number; entities: number };

const summary = async (page: Page): Promise<Summary> => JSON.parse((await page.locator(".gs-player").getAttribute("data-state")) ?? "null");

/** The centre of a board cell in page pixels: the inverse of the renderer's camera fit. */
async function cellPoint(page: Page, x: number, y: number): Promise<[number, number]> {
  const { width, height } = await summary(page);
  const box = (await page.locator(".gs-canvas").boundingBox())!;
  const scale = Math.max((width + 1.2) / box.width, (height + 1.2) / box.height);
  return [box.x + box.width / 2 + (x + 0.5 - width / 2) / scale, box.y + box.height / 2 + (y + 0.5 - height / 2) / scale];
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

test.afterEach(() => {
  expect(problems, "the page reported problems").toEqual([]);
});

test("Hearthfrost: a tap breathes an ember, the Frost answers, Undo takes both back, and the keys play too", async ({ page }) => {
  await page.goto("/#hearthfrost");
  await expect(page.locator(".gs-title")).toHaveText("Hearthfrost");
  await expect(page.locator(".gs-player")).toHaveAttribute("data-state", /"level":0/);
  const start = await summary(page);
  // Sixteen panes, two embers, two crystals.
  expect(start).toMatchObject({ width: 4, height: 4, entities: 20 });
  expect(start.vars).toMatchObject({ embers: 2, frost: 2, open: [8, 13, 22, 27] });
  await expect(page.locator(".gs-player")).toContainText("Embers2");
  await expect(page.locator(".gs-player")).toContainText("Frost2");
  await expect(page.locator(".gs-player")).toContainText("TurnYours");

  // A corner encloses nothing: the tap is refused.
  await page.mouse.click(...(await cellPoint(page, 0, 0)));
  expect((await summary(page)).entities).toBe(20);

  // (0,1) encloses the crystal at (1,1). The move and the answer are shown in steps; the end is one piece each more.
  await page.mouse.click(...(await cellPoint(page, 0, 1)));
  await expect.poll(async () => (await summary(page)).entities).toBe(22);
  expect((await summary(page)).vars).toMatchObject({ embers: 3, frost: 3, turn: "you", lastAt: 7 });
  await expect(page.locator(".gs-player")).toContainText("Embers3");
  await expect(page.locator(".gs-player")).toContainText("Frost3");

  // One Undo is the player's ember and the Frost's crystal.
  await page.keyboard.press("z");
  await expect.poll(async () => (await summary(page)).entities).toBe(20);
  expect((await summary(page)).vars).toMatchObject({ embers: 2, frost: 2, lastAt: -1 });

  // By keys: the first arrow shows the mark on the first pane, the second moves it to (0,1), Space breathes there.
  await page.keyboard.press("ArrowDown");
  await expect.poll(async () => (await summary(page)).vars.keyed).toBe(true);
  await expect(page.locator(".gs-player button", { hasText: "Breathe" })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect.poll(async () => (await summary(page)).vars.cur).toBe(13);
  await page.keyboard.press(" ");
  await expect.poll(async () => (await summary(page)).entities).toBe(22);
  expect((await summary(page)).vars).toMatchObject({ embers: 3, frost: 3, lastAt: 7 });
  expect((await summary(page)).outcome).toBeNull();
});
