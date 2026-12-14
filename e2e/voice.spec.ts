// The voice of a game with spoken lines. The synthesizer's model is not fetched in a test (playwright.config.ts
// lets no test reach the internet), so what is seen here is the rest: that a page has no voice unless its address asks (`?voice`), who is offered one there, that a game plays on
// when there is none to be had, and that the player's choice to turn it off is kept.
import { expect, test } from "@playwright/test";

test("a story has the voice off and no button for it, unless the address asks for the voice", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/voice/")) asked.push(request.url());
  });
  await page.goto("/#foghorn-night");
  const player = page.locator(".gs-player");
  await expect(player).toHaveAttribute("data-voice", "off");
  await expect(page.locator(".gs-voice")).toHaveCount(0);
  // Reading on by itself is still offered, and the story is read as ever.
  await expect(page.locator(".gs-auto")).toHaveCount(1);
  const first = await page.locator(".gs-text").textContent();
  await page.keyboard.press("Enter");
  await expect(page.locator(".gs-text")).not.toHaveText(first!);
  await expect(player).toHaveAttribute("data-voice", "off");
  await expect(player).not.toHaveAttribute("data-voice-fell", "1");
  // Nothing of the voice's model was asked for.
  expect(asked).toEqual([]);
});

test("a story with spoken lines offers a voice, and reads on when the voice cannot be fetched", async ({ page }) => {
  await page.goto("/?voice#foghorn-night");
  const player = page.locator(".gs-player");
  const voice = page.locator(".gs-voice");
  await expect(voice).toHaveAttribute("aria-pressed", "true");
  // The voice is asked for as soon as the story is opened, before anything is touched; the model is out of reach,
  // and the story goes on all the same.
  await expect(player).toHaveAttribute("data-voice", "failed");
  const first = await page.locator(".gs-text").textContent();
  await page.keyboard.press("Enter");
  await expect(page.locator(".gs-text")).not.toHaveText(first!);
  await expect(voice).toHaveAttribute("aria-label", "Voice: not available here");
  const second = await page.locator(".gs-text").textContent();
  await page.keyboard.press("Enter");
  await expect(page.locator(".gs-text")).not.toHaveText(second!);
  await expect(player).toHaveAttribute("data-said", "0");
});

test("the voice is turned off with its button, and the browser keeps that", async ({ page }) => {
  await page.goto("/?voice#dawn-bell");
  const player = page.locator(".gs-player");
  await expect(page.locator(".gs-voice")).toHaveAttribute("aria-pressed", "true");
  await page.locator(".gs-voice").click();
  await expect(player).toHaveAttribute("data-voice", "off");
  await expect(page.locator(".gs-voice")).toHaveAttribute("aria-pressed", "false");
  // Off, nothing is asked of the synthesizer: a step leaves the voice where it was.
  await page.keyboard.press("ArrowDown");
  await expect(player).toHaveAttribute("data-voice", "off");
  await page.reload();
  await expect(page.locator(".gs-player")).toHaveAttribute("data-voice", "off");
  await page.locator(".gs-voice").click();
  await expect(page.locator(".gs-player")).not.toHaveAttribute("data-voice", "off");
});

test("a page ended while the voice was being made has the voice off the next time, and says why", async ({ page, context }) => {
  // The model is asked for and never comes: the voice stays at its loading for as long as the page lives.
  await context.route("**/api/voice/**", () => undefined);
  await page.goto("/?voice#foghorn-night");
  await expect(page.locator(".gs-player")).toHaveAttribute("data-voice", "loading");
  // While it is at that, and the page in view, the browser keeps a mark of it.
  await expect.poll(() => page.evaluate(() => localStorage.getItem("mulmogamescript.voiceBusy"))).toBe("1");
  // A page that never took the mark away — ended by the browser in the middle, as a telephone short of memory ends
  // one — leaves it for the next visit: stood in for here by a second page, opened while the first still is.
  const next = await context.newPage();
  await next.goto("/?voice#foghorn-night");
  const player = next.locator(".gs-player");
  await expect(player).toHaveAttribute("data-voice", "off");
  await expect(player).toHaveAttribute("data-voice-fell", "1");
  await expect(next.locator(".gs-voicing")).toHaveText(/Voice turned off: it stopped this page last time/);
  // The story is read all the same.
  const first = await next.locator(".gs-text").textContent();
  await next.keyboard.press("Enter");
  await expect(next.locator(".gs-text")).not.toHaveText(first!);
  // Asked for again, it is tried again, and nothing more is said of last time.
  await next.locator(".gs-voice").click();
  await expect(player).not.toHaveAttribute("data-voice", "off");
  await expect(player).not.toHaveAttribute("data-voice-fell", "1");
  expect(await next.evaluate(() => localStorage.getItem("mulmogamescript.voiceFell"))).toBeNull();
});

test("a page left in the ordinary way while the voice was being made leaves no mark", async ({ page, context }) => {
  await context.route("**/api/voice/**", () => undefined);
  await page.goto("/?voice#foghorn-night");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("mulmogamescript.voiceBusy"))).toBe("1");
  await page.reload();
  await expect(page.locator(".gs-player")).toHaveAttribute("data-voice", "loading");
  await expect(page.locator(".gs-player")).not.toHaveAttribute("data-voice-fell", "1");
});

test("a game that says nothing aloud has no voice button", async ({ page }) => {
  await page.goto("/?voice#lantern-keeper");
  await expect(page.locator(".gs-player")).toBeVisible();
  await expect(page.locator(".gs-voice")).toHaveCount(0);
});
