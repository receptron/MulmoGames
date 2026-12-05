// Stormglass Run in a real browser: the view climbs a long sky by itself, held keys steer and fire, and a finger
// that is held still keeps the skiff where it is in the picture while the sky scrolls under it — all read from
// `data-state` on the player.
import { expect, test, type Page } from "@playwright/test";

type Summary = {
  level: number;
  vars: Record<string, number> & { grip: { x: number; y: number } | null };
  outcome: { result: string } | null;
  width: number;
  height: number;
  entities: number;
  follow: { x: number; y: number };
};

const summary = async (page: Page): Promise<Summary> => JSON.parse((await page.locator(".gs-player").getAttribute("data-state")) ?? "null");

let problems: string[];

const watch = (page: Page) => {
  page.on("pageerror", (error) => problems.push(`uncaught: ${error.message}`));
  page.on("console", (message) => {
    if (message.text().includes("GL Driver Message")) return;
    if (message.type() === "error" || message.type() === "warning") problems.push(`${message.type()}: ${message.text()}`);
  });
  page.on("requestfailed", (request) => problems.push(`request failed: ${request.url()}`));
  page.on("response", (response) => {
    if (response.status() >= 400) problems.push(`${response.status()}: ${response.url()}`);
  });
};

test.beforeEach(({ page }) => {
  problems = [];
  watch(page);
});

test.afterEach(() => {
  expect(problems, "the page reported problems").toEqual([]);
});

test("Stormglass Run: the sky scrolls by itself, held keys steer and fire, and squalls burst for points", async ({ page }) => {
  await page.goto("/#stormglass-run");
  await expect(page.locator(".gs-title")).toHaveText("Stormglass Run");
  await expect(page.locator(".gs-player")).toHaveAttribute("data-state", /"level":0/);
  const start = await summary(page);
  expect(start.vars).toMatchObject({ step: 0, lives: 3, power: 1, score: 0 });
  // The sky is far longer than the picture: eleven cells by seventy-two, of which fifteen rows show.
  expect([start.width, start.height]).toEqual([11, 72]);
  expect(start.follow).toEqual({ x: 5, y: 64 });
  // The read-outs lie over the sky where the game put them; the score is the large one.
  await expect(page.locator(".gs-player .gs-place-top .gs-chip.gs-size-large")).toHaveText(["Score0"]);
  await expect(page.locator(".gs-player .gs-place-top-left .gs-chip")).toHaveText([/^Hull/, "Glass1"]);
  await expect(page.locator(".gs-player .gs-place-bottom .gs-chip")).toHaveCount(0);
  await expect(page.locator(".gs-player .gs-button", { hasText: "Fire" })).toBeVisible();
  // Five skies, each longer than the screen.
  await expect(page.locator(".gs-levels option")).toHaveCount(5);

  // Nothing moves until the first input. Fire held starts the clock, and from then on the view climbs on its own.
  await page.locator(".gs-canvas").focus();
  await page.keyboard.down(" ");
  await expect.poll(async () => (await summary(page)).vars.step).toBeGreaterThan(0);
  await expect.poll(async () => (await summary(page)).follow.y, { timeout: 10000 }).toBeLessThan(63);
  // A gust comes down the middle, straight into the held fire: bolts are made, it bursts, and that is ten points.
  await expect.poll(async () => (await summary(page)).vars.score, { timeout: 10000 }).toBe(10);
  await expect(page.locator(".gs-player .gs-place-top .gs-chip.gs-size-large")).toHaveText(["Score10"]);

  // Its neighbour comes down two columns to the left: the arrow held for a third of a second takes the skiff under it.
  await page.keyboard.down("ArrowLeft");
  await page.waitForTimeout(330);
  await page.keyboard.up("ArrowLeft");
  await expect.poll(async () => (await summary(page)).vars.score, { timeout: 10000 }).toBe(20);
  const later = await summary(page);
  // All the while the view has gone on climbing: the camera's eye is well up the sky, and the play is not over.
  expect(later.follow.y).toBeLessThan(62);
  expect(later.outcome).toBeNull();
  await page.keyboard.up(" ");

  // R starts the sky again, from the bottom.
  await page.keyboard.press("r");
  await expect.poll(async () => (await summary(page)).vars.step).toBe(0);
  expect((await summary(page)).follow).toEqual({ x: 5, y: 64 });
});

test("Stormglass Run: on a phone a finger held down fires, and held still it keeps its hold while the sky scrolls under it", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  watch(page);
  await page.goto("/#stormglass-run");
  await expect(page.locator(".gs-player")).toHaveAttribute("data-state", /"level":0/);
  // The picture keeps most of a phone's screen.
  const box = (await page.locator(".gs-canvas").boundingBox())!;
  expect(box.width).toBeGreaterThan(300);
  expect(box.height).toBeGreaterThan(380);
  await expect(page.locator(".gs-player .gs-button", { hasText: "Fire" })).toBeVisible();

  // A finger goes down in the lower middle of the picture and stays.
  const session = await context.newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) =>
    session.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  const [x, y] = [box.x + box.width / 2, box.y + box.height * 0.6];
  await touch("touchStart", x, y);
  // That starts the clock and takes hold: where the finger is, counted in rows of the picture.
  await expect.poll(async () => (await summary(page)).vars.grip).not.toBeNull();
  await expect.poll(async () => (await summary(page)).vars.step).toBeGreaterThan(20);
  const held = await summary(page);
  expect(held.vars.grip!.x).toBeCloseTo(5, 0);
  // The skiff fires by itself while the finger is down: the gust coming down the middle bursts.
  await expect.poll(async () => (await summary(page)).vars.score, { timeout: 10000 }).toBe(10);
  // Meanwhile the view has climbed more than a row, and the finger, which has not moved, still holds the same
  // row of the picture: what it points at on the map is worked out anew on every tick.
  await expect.poll(async () => (await summary(page)).follow.y, { timeout: 10000 }).toBeLessThan(held.follow.y - 1);
  const after = await summary(page);
  expect(Math.abs(after.vars.grip!.y - held.vars.grip!.y)).toBeLessThan(0.3);

  // Dragged two columns to the left, the hold goes with it — and the skiff, under the next gust.
  const column = box.width / 11;
  for (let i = 1; i <= 8; i++) {
    await touch("touchMove", x - (i * column) / 4, y);
    await page.waitForTimeout(40);
  }
  await expect.poll(async () => (await summary(page)).vars.grip!.x).toBeLessThan(3.5);
  await expect.poll(async () => (await summary(page)).vars.score, { timeout: 10000 }).toBe(20);
  // Lifted, the hold is gone.
  await touch("touchEnd");
  await expect.poll(async () => (await summary(page)).vars.grip).toBeNull();
  expect((await summary(page)).outcome).toBeNull();
  await context.close();
});
