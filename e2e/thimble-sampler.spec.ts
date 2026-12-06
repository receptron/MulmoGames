// Thimble Sampler in a real browser: the clues stand in a margin the script made, a drag works a run, a tap goes
// round stitch, bare and clear, a right click marks bare, the keys move a hoop, and the finished picture stays in
// view with its name. On a phone a 10 × 10 picture has squares a finger can hit.
import { expect, test, type Page } from "@playwright/test";

type Summary = { level: number; vars: Record<string, unknown>; outcome: { result: string } | null; width: number; height: number; entities: number };

const summary = async (page: Page): Promise<Summary> => JSON.parse((await page.locator(".gs-player").getAttribute("data-state")) ?? "null");

/** How many page pixels a cell is across: the renderer's camera fit. */
async function cellSize(page: Page): Promise<number> {
  const { width, height } = await summary(page);
  const box = (await page.locator(".gs-canvas").boundingBox())!;
  return 1 / Math.max((width + 1.2) / box.width, (height + 1.2) / box.height);
}

/** The centre of a square of the picture in page pixels; the margin of clues is skipped by what the state says of it. */
async function square(page: Page, x: number, y: number): Promise<[number, number]> {
  const { width, height, vars } = await summary(page);
  const box = (await page.locator(".gs-canvas").boundingBox())!;
  const size = await cellSize(page);
  return [box.x + box.width / 2 + (Number(vars.ox) + x + 0.5 - width / 2) * size, box.y + box.height / 2 + (Number(vars.oy) + y + 0.5 - height / 2) * size];
}

/** A drag from one square to another, quick enough not to be taken for a hold. */
async function drag(page: Page, from: [number, number], to: [number, number]): Promise<void> {
  const [ax, ay] = await square(page, ...from);
  const [bx, by] = await square(page, ...to);
  await page.mouse.move(ax, ay);
  await page.mouse.down();
  await page.mouse.move((ax + bx) / 2, (ay + by) / 2);
  await page.mouse.move(bx, by);
  await page.mouse.up();
}

const stitches = (page: Page, count: number) => expect(page.locator(".gs-player")).toContainText(`Stitches${count}`);
const done = async (page: Page) => (await summary(page)).vars.rowDone;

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

test("Thimble Sampler: a drag works a run, taps and a right click mark, the keys move a hoop, and the picture is shown with its name", async ({ page }) => {
  // Many taps and drags, each waiting for the page: on a busy runner they take longer than a test is given by default.
  test.setTimeout(120_000);
  await page.goto("/#thimble-sampler");
  await expect(page.locator(".gs-title")).toHaveText("Thimble Sampler");
  await expect(page.locator(".gs-player")).toHaveAttribute("data-state", /"level":0/);
  const start = await summary(page);
  // A picture of 5 × 5 with two numbers at most beside a line: the script made a margin of two cells for them.
  expect(start).toMatchObject({ width: 7, height: 7 });
  expect(start.vars).toMatchObject({ w: 5, h: 5, ox: 2, oy: 2, won: 0, rowDone: [0, 0, 0, 0, 0] });
  await expect(page.locator(".gs-player")).toContainText("Lines0/10");
  await stitches(page, 0);

  // A drag along the second row stitches all five squares in one move, and the row's number is met.
  await drag(page, [0, 1], [4, 1]);
  await stitches(page, 5);
  expect(await done(page)).toEqual([0, 1, 0, 0, 0]);
  await expect(page.locator(".gs-player")).toContainText("Lines1/10");

  // A right click marks the corner bare; the three beside it are dragged in, and the row reads 3.
  await page.mouse.click(...(await square(page, 0, 0)), { button: "right" });
  await drag(page, [1, 0], [3, 0]);
  await stitches(page, 8);
  expect(await done(page)).toEqual([1, 1, 0, 0, 0]);
  // The corner was marked: a tap clears the mark first, and only the next one stitches — which spoils the row.
  await page.mouse.click(...(await square(page, 0, 0)));
  await stitches(page, 8);
  expect(await done(page)).toEqual([1, 1, 0, 0, 0]);
  await page.mouse.click(...(await square(page, 0, 0)));
  await stitches(page, 9);
  expect(await done(page)).toEqual([0, 1, 0, 0, 0]);
  await page.keyboard.press("z");
  await stitches(page, 8);
  expect(await done(page)).toEqual([1, 1, 0, 0, 0]);

  // A tap stitches; a second tap on the same square marks it bare instead.
  await page.mouse.click(...(await square(page, 2, 2)));
  await stitches(page, 9);
  await page.mouse.click(...(await square(page, 2, 2)));
  await stitches(page, 8);

  // By keys: the first arrow shows the hoop where the last tap was, the next ones move it; Space stitches, X marks bare.
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await summary(page)).vars).toMatchObject({ keys: 1, cx: 2, cy: 2 });
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect.poll(async () => (await summary(page)).vars.cx).toBe(0);
  await page.keyboard.press(" ");
  await stitches(page, 9);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press(" ");
  await stitches(page, 10);
  await page.keyboard.press("x");
  await stitches(page, 9);
  expect((await summary(page)).vars.brush).toBe(2);
  await page.keyboard.press("x");
  await page.keyboard.press(" ");
  await stitches(page, 10);

  // The pointer again: the hoop goes away, and the buttons then only choose what a tap does.
  await drag(page, [3, 2], [4, 2]);
  await stitches(page, 12);
  expect(await done(page)).toEqual([1, 1, 1, 0, 0]);
  expect((await summary(page)).vars.keys).toBe(0);
  await page.locator(".gs-player button", { hasText: "Skip" }).click();
  await expect.poll(async () => (await summary(page)).vars.brush).toBe(2);
  await expect(page.locator(".gs-player button", { hasText: "Skip" })).toContainText("◆");
  await stitches(page, 12);
  await page.locator(".gs-player button", { hasText: "Stitch" }).click();
  await expect.poll(async () => (await summary(page)).vars.brush).toBe(1);

  // The last two rows finish it. The picture is not covered: the result is told in a strip under it, with the picture's name.
  await drag(page, [0, 3], [4, 3]);
  await drag(page, [1, 4], [3, 4]);
  await expect.poll(async () => (await summary(page)).outcome?.result).toBe("win");
  await stitches(page, 20);
  await expect(page.locator(".gs-overlay .gs-result")).toHaveText("Level complete");
  await expect(page.locator(".gs-overlay .gs-level-name")).toHaveText("Button");
  const strip = (await page.locator(".gs-overlay").boundingBox())!;
  await expect
    .poll(async () => {
      const canvas = (await page.locator(".gs-canvas").boundingBox())!;
      return canvas.y + canvas.height;
    }, "the board is drawn above the strip")
    .toBeLessThanOrEqual(strip.y + 1);
  await page.locator(".gs-overlay button", { hasText: "Next level" }).click();
  await expect(page.locator(".gs-player")).toHaveAttribute("data-state", /"level":1,/);
  expect((await summary(page)).outcome).toBeNull();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });

  test("Thimble Sampler: a 10 × 10 picture has squares a finger can hit; the largest is small, and the pad works it square by square", async ({ page }) => {
    await page.goto("/#thimble-sampler");
    await expect(page.locator(".gs-player")).toHaveAttribute("data-state", /"level":0/);
    // The first 10 × 10 picture, with its margin of clues.
    await page.locator(".gs-levels").selectOption({ label: "13. Cat" });
    await expect(page.locator(".gs-player")).toHaveAttribute("data-state", /"level":12,/);
    expect((await summary(page)).vars).toMatchObject({ w: 10, h: 10 });
    expect(await cellSize(page), "a 10 × 10 picture on a phone").toBeGreaterThanOrEqual(24);
    await page.touchscreen.tap(...(await square(page, 4, 4)));
    await stitches(page, 1);
    await page.touchscreen.tap(...(await square(page, 5, 4)));
    await stitches(page, 2);

    // The largest: 15 × 15 and four numbers beside a row. The squares are under what a finger hits surely…
    await page.locator(".gs-levels").selectOption({ label: "20. Owl" });
    await expect(page.locator(".gs-player")).toHaveAttribute("data-state", /"level":19,/);
    const small = await cellSize(page);
    expect(small).toBeGreaterThanOrEqual(16);
    expect(small).toBeLessThan(24);
    // …so the pad under the board moves the hoop a square at a time and the buttons work the square it is on.
    await page.locator(".gs-pad-right").tap();
    await page.locator(".gs-pad-right").tap();
    await page.locator(".gs-pad-down").tap();
    await expect.poll(async () => (await summary(page)).vars).toMatchObject({ keys: 1, cx: 1, cy: 1 });
    await page.locator(".gs-player button", { hasText: "Stitch" }).tap();
    await stitches(page, 1);
    await page.locator(".gs-player button", { hasText: "Skip" }).tap();
    await stitches(page, 0);
  });
});
