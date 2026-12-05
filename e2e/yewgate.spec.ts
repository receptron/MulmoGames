// Yewgate in a real browser: the camera is the walker's own eyes. A turn changes the way it looks and the whole
// picture with it; a step moves it; the Map button shows the same maze from above; and the keys walk a maze out.
import { expect, test, type Page } from "@playwright/test";

type Summary = {
  level: number;
  vars: Record<string, unknown>;
  outcome: { result: string; message: string } | null;
  width: number;
  height: number;
  entities: number;
  follow: { x: number; y: number };
  camera: { zoom: number; heading: number; above?: true };
};

const summary = async (page: Page): Promise<Summary> => JSON.parse((await page.locator(".gs-player").getAttribute("data-state")) ?? "null");

/** The colours along a row and a column through the middle of the picture: what a turn must change. */
async function picture(page: Page): Promise<string> {
  return page.evaluate(async () => {
    // Asked for now, this frame's callback runs after the renderer's: the canvas still holds what it drew.
    await new Promise((done) => requestAnimationFrame(done));
    const canvas = document.querySelector<HTMLCanvasElement>(".gs-canvas")!;
    const copy = document.createElement("canvas");
    copy.width = canvas.width;
    copy.height = canvas.height;
    const pen = copy.getContext("2d", { willReadFrequently: true })!;
    pen.drawImage(canvas, 0, 0);
    const out: string[] = [];
    for (let i = 1; i < 24; i++) {
      for (const [x, y] of [
        [(copy.width * i) / 24, copy.height * 0.45],
        [(copy.width * i) / 24, copy.height * 0.8],
        [copy.width / 2, (copy.height * i) / 24],
      ]) {
        const [r, g, b] = pen.getImageData(Math.floor(x!), Math.floor(y!), 1, 1).data;
        out.push(`${r},${g},${b}`);
      }
    }
    return out.join(" ");
  });
}

/** The picture once it has stopped changing: a turn and a step are eased over a few frames. */
async function settled(page: Page): Promise<string> {
  let last = await picture(page);
  await expect
    .poll(
      async () => {
        const now = await picture(page);
        const still = now === last;
        last = now;
        return still;
      },
      { intervals: [150], timeout: 10000 },
    )
    .toBe(true);
  return last;
}

/** How many of the sampled points differ between two pictures (of 69). */
const differing = (a: string, b: string): number => {
  const [one, other] = [a.split(" "), b.split(" ")];
  return one.filter((colour, i) => colour !== other[i]).length;
};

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

test("Yewgate: seen from the walker's eyes — a turn turns the picture, a step moves it, and the map shows the maze from above", async ({ page }) => {
  await page.goto("/#yewgate");
  await expect(page.locator(".gs-title")).toHaveText("Yewgate");
  await expect(page.locator(".gs-player")).toHaveAttribute("data-state", /"level":0/);
  const start = await summary(page);
  expect(start).toMatchObject({ width: 7, height: 7, follow: { x: 1, y: 5 }, vars: { steps: 0, mapOpen: false } });
  // Facing north: up the map, which is three quarters of a turn clockwise from east.
  expect(start.camera.heading).toBeCloseTo((3 * Math.PI) / 2, 5);
  expect(start.camera.above).toBeUndefined();
  await expect(page.locator(".gs-player")).toContainText("FacingNorth");
  const north = await settled(page);
  // Hedges to both sides, path underfoot, sky above: several colours, not one flat wall.
  expect(new Set(north.split(" ")).size).toBeGreaterThanOrEqual(4);

  // A quarter turn right: the walker stays where it is, the camera looks east — at the hedge beside the walk.
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await summary(page)).camera.heading).toBe(0);
  expect((await summary(page)).follow).toEqual({ x: 1, y: 5 });
  await expect(page.locator(".gs-player")).toContainText("FacingEast");
  const east = await settled(page);
  expect(differing(east, north), "the picture must change with the turn").toBeGreaterThan(15);

  // And back: the same place, the same facing, the same picture.
  await page.keyboard.press("ArrowLeft");
  await expect.poll(async () => (await summary(page)).camera.heading).toBeCloseTo((3 * Math.PI) / 2, 5);
  expect(differing(await settled(page), north), "turned back, the picture is what it was").toBeLessThan(3);

  // A step forward moves the eyes: the end of the walk is nearer.
  await page.keyboard.press("ArrowUp");
  await expect.poll(async () => (await summary(page)).follow).toEqual({ x: 1, y: 4 });
  expect((await summary(page)).vars.steps).toBe(1);
  expect(differing(await settled(page), north)).toBeGreaterThan(5);

  // The map: the same state from straight above. The camera says so, and the picture is another one again.
  const walking = await settled(page);
  await page.locator(".gs-player button", { hasText: "Map" }).click();
  await expect.poll(async () => (await summary(page)).camera.above).toBe(true);
  await expect(page.locator(".gs-player button", { hasText: "Walk" })).toBeVisible();
  expect(differing(await settled(page), walking)).toBeGreaterThan(15);
  await page.keyboard.press("m");
  await expect.poll(async () => (await summary(page)).vars.mapOpen).toBe(false);
  expect(differing(await settled(page), walking)).toBeLessThan(3);

  // Undo takes back the last input, and looking at the map was two: the third Undo is the step.
  for (const key of ["z", "z", "z"]) await page.keyboard.press(key);
  await expect.poll(async () => (await summary(page)).follow).toEqual({ x: 1, y: 5 });
  expect((await summary(page)).vars).toMatchObject({ steps: 0, mapOpen: false });

  // The whole first maze by the keys: up the west walk, along the north, down the east, and round into the moonbeam.
  const walk = "UUUU R UUUU R UUUU R UU R UU".replaceAll(" ", "");
  for (const key of walk) await page.keyboard.press(key === "U" ? "ArrowUp" : "ArrowRight");
  await expect.poll(async () => (await summary(page)).outcome?.result).toBe("win");
  expect((await summary(page)).vars.steps).toBe(16);
  await expect(page.locator(".gs-message")).toHaveText("Out through the moonlit gap in 16 steps.");
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });

  test("Yewgate: the pad under the thumb turns and steps, and everything laid over the picture is inside it", async ({ page }) => {
    await page.goto("/#yewgate");
    await expect(page.locator(".gs-player")).toHaveAttribute("data-state", /"level":0/);
    const box = (await page.locator(".gs-canvas").boundingBox())!;
    expect(box.width, "the picture has the width of the phone").toBeGreaterThanOrEqual(388);
    expect(box.height, "and most of what is left of its height").toBeGreaterThan(380);
    for (const name of ["Map", "Undo", "Restart"]) {
      const button = (await page.locator(".gs-player button", { hasText: name }).first().boundingBox())!;
      expect(button.x, name).toBeGreaterThanOrEqual(0);
      expect(button.x + button.width, name).toBeLessThanOrEqual(390);
    }
    await page.locator(".gs-pad-right").tap();
    await expect.poll(async () => (await summary(page)).camera.heading).toBe(0);
    await page.locator(".gs-pad-left").tap();
    await page.locator(".gs-pad-up").tap();
    await expect.poll(async () => (await summary(page)).follow).toEqual({ x: 1, y: 4 });
    await page.locator(".gs-pad-down").tap();
    await expect.poll(async () => (await summary(page)).follow).toEqual({ x: 1, y: 5 });
    expect((await summary(page)).vars.steps).toBe(2);
    await page.locator(".gs-player button", { hasText: "Map" }).tap();
    await expect.poll(async () => (await summary(page)).camera.above).toBe(true);
  });
});
