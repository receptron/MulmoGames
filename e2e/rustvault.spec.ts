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

// A world of pictures and models is slow to draw where there is no graphics card, and slower beside other tests: the
// clock then lets time go rather than rush, so every wait here is for what happens, however long it takes.
const SLOW = { timeout: 90_000 };
test.beforeEach(() => test.setTimeout(240_000));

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
  await expect.poll(async () => (await summary(page)).textures, SLOW).toBeGreaterThanOrEqual(6);
  // Pictures under a light and in fog give far more colours than flat shapes do.
  await expect.poll(() => colours(page), SLOW).toBeGreaterThan(60);
});

test("Rustvault: the keys walk and turn, a shot fells a ticker, and the map looks from above", async ({ page }) => {
  await open(page);
  const start = await summary(page);
  expect(start.camera.heading).toBe(0);
  // Forward, toward the door of the first room, which opens as the hero comes — and lets the tickers in the hall see in.
  await page.keyboard.down("w");
  await expect.poll(async () => (await summary(page)).follow.x, SLOW).toBeGreaterThan(3);
  await page.keyboard.up("w");
  // They come through the doorway, which is straight ahead: held down, the gun fires as often as it cools.
  // (Either one falls, or — on a machine too busy to keep the clock — the hero does; both are the game running.)
  await page.keyboard.down(" ");
  await expect
    .poll(async () => {
      const now = await summary(page);
      return Number(now.vars.felled) > 0 || now.outcome !== null;
    }, SLOW)
    .toBe(true);
  await page.keyboard.up(" ");
  if ((await summary(page)).outcome !== null) return;
  // Turning is a key held.
  const before = (await summary(page)).camera.heading;
  await page.keyboard.down("ArrowRight");
  await expect.poll(async () => (await summary(page)).camera.heading, SLOW).toBeGreaterThan(before + 0.3);
  await page.keyboard.up("ArrowRight");
  // The map: the same vault from above, and back.
  if ((await summary(page)).outcome === null) {
    await page.keyboard.press("m");
    await expect.poll(async () => (await summary(page)).camera.above, SLOW).toBe(true);
    await page.keyboard.press("m");
    await expect.poll(async () => (await summary(page)).camera.above, SLOW).toBeUndefined();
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
  await expect.poll(async () => (await summary(page)).camera.heading, SLOW).toBeCloseTo(0.84, 1);
  // And back by half as far.
  await drag(220, 160);
  await expect.poll(async () => (await summary(page)).camera.heading, SLOW).toBeCloseTo(0.42, 1);
});

/** Stands in for the lock: the page is told it holds the mouse, and that it lost it, by the event a browser raises. */
const standIn = (page: Page) =>
  page.addInitScript(() => {
    let locked: Element | null = null;
    Object.defineProperty(document, "pointerLockElement", { get: () => locked });
    const change = (to: Element | null) => {
      locked = to;
      document.dispatchEvent(new Event("pointerlockchange"));
    };
    HTMLCanvasElement.prototype.requestPointerLock = function (this: HTMLCanvasElement) {
      change(this);
      return Promise.resolve();
    };
    document.exitPointerLock = () => change(null);
  });

test("Rustvault: the mouse taken back lets go of the trigger", async ({ page }) => {
  // This browser refuses to lock the pointer when it has no window, so the lock itself is stood in for: the page is
  // told it holds the mouse, and later that it lost it, by the event a browser raises. What the shell does on hearing
  // that is its own.
  await standIn(page);
  await open(page);
  const box = (await page.locator(".gs-canvas").boundingBox())!;
  // The first click gives the mouse to the game.
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect.poll(() => page.evaluate(() => document.pointerLockElement !== null), SLOW).toBe(true);
  // The button held is the trigger held: the gun fires as often as it cools.
  await page.mouse.down();
  await expect.poll(async () => Number((await summary(page)).vars.flash), SLOW).toBeGreaterThan(0);
  // Escape, another window: the page loses the mouse while the button is still down, and will not hear it let go.
  await page.evaluate(() => document.exitPointerLock());
  // The gun cools once and stays cool: looked at many times over, never mid-shot again.
  await expect.poll(async () => Number((await summary(page)).vars.cool), SLOW).toBe(0);
  for (let i = 0; i < 12; i++) {
    const now = await summary(page);
    expect([now.vars.cool, now.vars.flash]).toEqual([0, 0]);
    await page.waitForTimeout(60);
  }
  await page.mouse.up();
});

test("Rustvault: over the map the mouse is the page's again, and a deeper level is its own place", async ({ page }) => {
  await standIn(page);
  await open(page);
  const box = (await page.locator(".gs-canvas").boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect.poll(() => page.evaluate(() => document.pointerLockElement !== null), SLOW).toBe(true);
  // The map: nobody looks round over it, so the game lets the mouse go.
  await page.keyboard.press("m");
  await expect.poll(async () => (await summary(page)).camera.above, SLOW).toBe(true);
  await expect.poll(() => page.evaluate(() => document.pointerLockElement === null), SLOW).toBe(true);
  // A click there does not take it back, nor fire.
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  expect(await page.evaluate(() => document.pointerLockElement === null)).toBe(true);
  expect(Number((await summary(page)).vars.flash)).toBe(0);
  await page.keyboard.press("m");
  await expect.poll(async () => (await summary(page)).camera.above, SLOW).toBeUndefined();
  // The deep vault has its own dark and its own floor: drawn without a complaint, pictures and all.
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
  const before = (await summary(page)).textures!;
  await page.locator(".gs-player select").selectOption({ index: 4 });
  await expect.poll(async () => (await summary(page)).level, SLOW).toBe(4);
  await expect.poll(async () => (await summary(page)).textures, SLOW).toBeGreaterThan(before);
  await expect.poll(() => colours(page), SLOW).toBeGreaterThan(30);
  expect(problems).toEqual([]);
});

test("Rustvault: the mouse's two buttons are told apart while both are down", async ({ page }) => {
  await standIn(page);
  await open(page);
  const box = (await page.locator(".gs-canvas").boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect.poll(() => page.evaluate(() => document.pointerLockElement !== null), SLOW).toBe(true);
  // Firing with the main button, then the other one down as well: the browser tells of that as a move, not a press.
  await page.mouse.down();
  await expect.poll(async () => Number((await summary(page)).vars.flash), SLOW).toBeGreaterThan(0);
  await page.mouse.down({ button: "right" });
  // The main one let go first, the other still down: the gun stops all the same.
  await page.mouse.up();
  await expect.poll(async () => Number((await summary(page)).vars.cool), SLOW).toBe(0);
  for (let i = 0; i < 12; i++) {
    const now = await summary(page);
    expect([now.vars.cool, now.vars.flash]).toEqual([0, 0]);
    await page.waitForTimeout(60);
  }
  await page.mouse.up({ button: "right" });
});
