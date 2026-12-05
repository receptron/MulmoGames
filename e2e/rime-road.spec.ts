// Rime Road in a real browser: a click points at a cell, a button builds there for coal, and the frost that
// then walks the road is melted by what was built — all read from `data-state` on the player.
import { expect, test, type Page } from "@playwright/test";

type Summary = {
  level: number;
  vars: Record<string, number> & { sel: { x: number; y: number } | null };
  outcome: { result: string } | null;
  width: number;
  height: number;
  entities: number;
};

const summary = async (page: Page): Promise<Summary> => JSON.parse((await page.locator(".gs-player").getAttribute("data-state")) ?? "null");

/** The centre of a board cell in page pixels: the inverse of the renderer's camera fit. */
async function cellPoint(page: Page, x: number, y: number): Promise<[number, number]> {
  const { width, height } = await summary(page);
  const box = (await page.locator(".gs-canvas").boundingBox())!;
  const scale = Math.max((width + 1.2) / box.width, (height + 1.2) / box.height);
  return [box.x + box.width / 2 + (x + 0.5 - width / 2) / scale, box.y + box.height / 2 + (y + 0.5 - height / 2) / scale];
}

const point = async (page: Page, x: number, y: number) => {
  await page.mouse.click(...(await cellPoint(page, x, y)));
  await expect.poll(async () => (await summary(page)).vars.sel).toEqual({ x, y });
};
const button = (page: Page, name: string) => page.locator(".gs-player .gs-button", { hasText: name });

let problems: string[];

test.beforeEach(({ page }) => {
  problems = [];
  page.on("pageerror", (error) => problems.push(`uncaught: ${error.message}`));
  page.on("console", (message) => {
    if (message.text().includes("GL Driver Message")) return;
    if (message.type() === "error" || message.type() === "warning") problems.push(`${message.type()}: ${message.text()}`);
  });
  page.on("requestfailed", (request) => problems.push(`request failed: ${request.url()}`));
  page.on("response", (response) => {
    if (response.status() >= 400) problems.push(`${response.status()}: ${response.url()}`);
  });
});

test.afterEach(() => {
  expect(problems, "the page reported problems").toEqual([]);
});

test("Rime Road: a click points, a button builds for coal, and what was built melts the frost that walks the road", async ({ page }) => {
  // A wave has to walk down the road: longer than the other tests.
  test.setTimeout(90_000);
  await page.goto("/#rime-road");
  await expect(page.locator(".gs-title")).toHaveText("Rime Road");
  await expect(page.locator(".gs-player")).toHaveAttribute("data-state", /"level":0/);
  const start = await summary(page);
  expect(start.vars).toMatchObject({ coal: 70, warmth: 10, wave: 0, step: 0, sel: null });
  // What the game is about is written large, where the game put it, over the board.
  await expect(page.locator(".gs-player .gs-place-top-left .gs-chip.gs-size-large")).toHaveText(["Warmth10", "Coal70"]);
  await expect(page.locator(".gs-player .gs-place-top .gs-chip")).toHaveText(["Wave0/4", "Next wave8s"]);

  // Nothing is offered until a cell is pointed at; the road itself offers nothing.
  await expect(button(page, "Brazier")).toBeHidden();
  await point(page, 1, 1);
  await expect(button(page, "Brazier")).toBeHidden();

  // Free snow beside the road: all three can be paid for.
  await point(page, 2, 2);
  await expect(button(page, "Brazier 20")).toBeVisible();
  await expect(button(page, "Sling 35")).toBeVisible();
  await expect(button(page, "Vent 45")).toBeVisible();
  // Pointing is not yet playing: the clock has not started.
  expect((await summary(page)).vars.step).toBe(0);

  await button(page, "Brazier 20").click();
  await expect.poll(async () => (await summary(page)).vars.coal).toBe(50);
  expect((await summary(page)).entities).toBe(start.entities + 1);
  // The cell holds a brazier now: it can be made stronger or sold, not built on.
  await expect(button(page, "Upgrade 20")).toBeVisible();
  await expect(button(page, "Sell +10")).toBeVisible();
  await expect(button(page, "Brazier")).toBeHidden();

  // A sling by its key; then 15 coal are left, which buys nothing: no button to build is there.
  await point(page, 4, 2);
  await page.keyboard.press("2");
  await expect.poll(async () => (await summary(page)).vars.coal).toBe(15);
  await point(page, 3, 2);
  await expect(button(page, "Brazier")).toBeHidden();
  await expect(button(page, "Vent")).toBeHidden();

  // The first press started the clock. Space calls the wave before its time, for a coal a second.
  await expect.poll(async () => (await summary(page)).vars.step).toBeGreaterThan(0);
  await page.keyboard.press(" ");
  await expect.poll(async () => (await summary(page)).vars.wave).toBe(1);
  await expect(page.locator(".gs-player .gs-place-top .gs-chip").first()).toHaveText("Wave1/4");
  expect((await summary(page)).vars.coal).toBeGreaterThan(15);
  await expect(button(page, "Call wave")).toBeHidden();

  // Frost comes down the road and the two fires melt it: creatures and embers are entities, and melted frost leaves coal.
  await expect.poll(async () => (await summary(page)).entities, { timeout: 15000 }).toBeGreaterThan(start.entities + 4);
  await expect.poll(async () => (await summary(page)).vars.melted, { timeout: 30000 }).toBeGreaterThanOrEqual(1);
  const later = await summary(page);
  expect(later.vars.warmth).toBe(10);
  expect(later.outcome).toBeNull();
});

test("Rime Road: a finger does the same on a phone, and nothing but the game's own buttons is under it", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.goto("/#rime-road");
  await expect(page.locator(".gs-player")).toHaveAttribute("data-state", /"level":0/);
  const start = await summary(page);
  // No direction pad: cells are tapped.
  await expect(page.locator(".gs-pad")).toBeHidden();
  await page.touchscreen.tap(...(await cellPoint(page, 2, 2)));
  await expect.poll(async () => (await summary(page)).vars.sel).toEqual({ x: 2, y: 2 });
  await button(page, "Vent 45").tap();
  await expect.poll(async () => (await summary(page)).vars.coal).toBe(25);
  expect((await summary(page)).entities).toBe(start.entities + 1);
  // The board keeps most of a phone's width.
  const box = (await page.locator(".gs-canvas").boundingBox())!;
  expect(box.width).toBeGreaterThan(300);
  expect(box.height).toBeGreaterThan(380);
  await context.close();
});
