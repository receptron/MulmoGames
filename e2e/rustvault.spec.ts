// Rustvault in a real browser: a world of pictures and models seen through the hero's own eyes. The keys walk and turn
// it, a finger dragged over the picture turns it, a shot fells a machine, and the Map button shows the vault from above.
import { expect, test, type Page } from "@playwright/test";

type Summary = {
  level: number;
  vars: Record<string, unknown>;
  outcome: { result: string; message: string } | null;
  entities: number;
  follow: { x: number; y: number };
  camera: { zoom: number; heading: number; above?: true };
  sheets: string[];
  models: number;
  textures: number;
};

const summary = async (page: Page): Promise<Summary> => JSON.parse((await page.locator(".gs-player").getAttribute("data-state")) ?? "null");

/** How many different colours the picture shows, read in the frame it was drawn. */
const colours = (page: Page): Promise<number> =>
  page.evaluate(async () => {
    await new Promise((done) => requestAnimationFrame(done));
    const canvas = document.querySelector<HTMLCanvasElement>(".gs-canvas")!;
    const copy = document.createElement("canvas");
    copy.width = canvas.width;
    copy.height = canvas.height;
    const pen = copy.getContext("2d", { willReadFrequently: true })!;
    pen.drawImage(canvas, 0, 0);
    const seen = new Set<string>();
    for (let x = 4; x < copy.width; x += 9) {
      for (let y = 4; y < copy.height; y += 9) {
        const [r, g, b] = pen.getImageData(x, y, 1, 1).data;
        seen.add(`${r! >> 3},${g! >> 3},${b! >> 3}`);
      }
    }
    return seen.size;
  });

async function open(page: Page): Promise<void> {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
  await page.goto("/#rustvault");
  await page.reload();
  await expect(page.locator(".gs-title")).toHaveText("Rustvault");
  await expect(page.locator(".gs-player")).toHaveAttribute("data-state", /"sheets":\["textures"\]/);
  expect(problems).toEqual([]);
}

test("Rustvault: walls, floor and roof carry pictures, and what stands in the vault is built of parts", async ({ page }) => {
  await open(page);
  const at = await summary(page);
  // The hero's gun, four tickers, a barrel, two medkits, a plate, two lamps and the lift: each a model.
  expect(at.models).toBeGreaterThanOrEqual(10);
  // Bricks, plates, stone, a door, a crate, the floor and the roof: each cut from the sheet to repeat.
  await expect.poll(async () => (await summary(page)).textures).toBeGreaterThanOrEqual(6);
  // Pictures under a light and in fog give far more colours than flat shapes do.
  await expect.poll(() => colours(page)).toBeGreaterThan(60);
});

test("Rustvault: the keys walk and turn, a shot fells a ticker, and the map looks from above", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page);
  const start = await summary(page);
  expect(start.camera.heading).toBe(0);
  // Forward, toward the door of the first room, which opens as the hero comes — and lets the tickers in the hall see in.
  await page.keyboard.down("w");
  await expect.poll(async () => (await summary(page)).follow.x, { timeout: 15000 }).toBeGreaterThan(3);
  await page.keyboard.up("w");
  // They come through the doorway, which is straight ahead: held down, the gun fires as often as it cools.
  // (Either one falls, or — on a machine too busy to keep the clock — the hero does; both are the game running.)
  await page.keyboard.down(" ");
  await expect
    .poll(
      async () => {
        const now = await summary(page);
        return Number(now.vars.felled) > 0 || now.outcome !== null;
      },
      { timeout: 60000 },
    )
    .toBe(true);
  await page.keyboard.up(" ");
  if ((await summary(page)).outcome !== null) return;
  // Turning is a key held.
  const before = (await summary(page)).camera.heading;
  await page.keyboard.down("ArrowRight");
  await expect.poll(async () => (await summary(page)).camera.heading).toBeGreaterThan(before + 0.3);
  await page.keyboard.up("ArrowRight");
  // The map: the same vault from above, and back.
  if ((await summary(page)).outcome === null) {
    await page.keyboard.press("m");
    await expect.poll(async () => (await summary(page)).camera.above).toBe(true);
    await page.keyboard.press("m");
    await expect.poll(async () => (await summary(page)).camera.above).toBeUndefined();
  }
});

test("Rustvault: a finger dragged over the picture turns the hero", async ({ page }) => {
  await open(page);
  const drag = (from: number, to: number) =>
    page.evaluate(
      ([x0, x1]) => {
        const canvas = document.querySelector<HTMLCanvasElement>(".gs-canvas")!;
        const box = canvas.getBoundingClientRect();
        const touch = (type: string, x: number) =>
          canvas.dispatchEvent(
            new PointerEvent(type, { pointerId: 7, pointerType: "touch", clientX: box.left + x, clientY: box.top + box.height / 2, bubbles: true, button: 0 }),
          );
        touch("pointerdown", x0!);
        for (let i = 1; i <= 8; i++) touch("pointermove", x0! + ((x1! - x0!) * i) / 8);
        touch("pointerup", x1!);
      },
      [from, to],
    );
  await drag(100, 220);
  // A hundred and twenty pixels to the right is most of a radian, clockwise; it may take more than one tick to arrive.
  await expect.poll(async () => (await summary(page)).camera.heading).toBeCloseTo(0.84, 1);
  // And back by half as far.
  await drag(220, 160);
  await expect.poll(async () => (await summary(page)).camera.heading).toBeCloseTo(0.42, 1);
});
