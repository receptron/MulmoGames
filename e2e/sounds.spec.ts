// The sounds JingleScript makes, in a real browser: made off the page's thread when a game opens, ready before they
// are wanted, and played without a complaint. What they sound like no test can say: that is for an ear.
import { expect, test, type Page } from "@playwright/test";

type Audio = { sounds: number; ready: number; failed: number };
const audio = async (page: Page): Promise<Audio> => JSON.parse((await page.locator(".gs-player").getAttribute("data-audio")) ?? "null");
const SLOW = { timeout: 90_000 };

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

for (const [id, title, count] of [
  ["foghorn-night", "霧笛の夜", 5],
  ["rustvault", "Rustvault", 9],
  ["orchard-tumble", "Orchard Tumble", 2],
  ["juniper-hop", "Juniper Hop", 3],
] as const) {
  test(`${title}: every sound of JingleScript's is made, and none fails`, async ({ page }) => {
    await page.goto(`/#${id}`);
    await expect(page.locator(".gs-title")).toHaveText(title);
    await expect.poll(() => audio(page), SLOW).toEqual({ sounds: count, ready: count, failed: 0 });
  });
}

test("Foghorn Night: the story is read with its sea behind it, and the horn sounds", async ({ page }) => {
  await page.goto("/#foghorn-night");
  await expect.poll(async () => (await audio(page)).ready, SLOW).toBe(5);
  // The sound card: what it is asked to play is counted, since nobody listens here.
  await page.evaluate(() => {
    const counted = ((window as unknown as { started: number[] }).started = [] as number[]);
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, ...args: Parameters<typeof start>) {
      counted.push(this.buffer?.duration ?? 0);
      return start.apply(this, args);
    };
  });
  // Reading on: a few pages of the story, each the Enter key.
  await expect(page.locator(".gs-dialog .gs-text")).toBeVisible();
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press("Enter");
    await page.waitForTimeout(150);
  }
  await expect.poll(() => page.evaluate(() => (window as unknown as { started: number[] }).started.length), SLOW).toBeGreaterThan(0);
  const started = await page.evaluate(() => (window as unknown as { started: number[] }).started);
  expect(started.length, "the sea behind the story is one of JingleScript's sounds, played from its audio").toBeGreaterThan(0);
  expect(Math.max(...started), "and it is as long as it was written").toBeGreaterThan(5);
});
