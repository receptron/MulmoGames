// The voice of a game with spoken lines. The synthesizer's model is not fetched in a test (playwright.config.ts
// lets no test reach the internet), so what is seen here is the rest: who is offered a voice, that a game plays on
// when there is none to be had, and that the player's choice to turn it off is kept.
import { expect, test } from "@playwright/test";

test("a story with spoken lines offers a voice, and reads on when the voice cannot be fetched", async ({ page }) => {
  await page.goto("/#foghorn-night");
  const player = page.locator(".gs-player");
  const voice = page.locator(".gs-voice");
  await expect(voice).toHaveAttribute("aria-pressed", "true");
  await expect(player).toHaveAttribute("data-voice", "idle");
  const first = await page.locator(".gs-text").textContent();
  // The first touch asks for the voice; the model is out of reach, and the story goes on all the same.
  await page.keyboard.press("Enter");
  await expect(page.locator(".gs-text")).not.toHaveText(first!);
  await expect(player).toHaveAttribute("data-voice", "failed");
  await expect(voice).toHaveAttribute("aria-label", "Voice: not available here");
  const second = await page.locator(".gs-text").textContent();
  await page.keyboard.press("Enter");
  await expect(page.locator(".gs-text")).not.toHaveText(second!);
  await expect(player).toHaveAttribute("data-said", "0");
});

test("the voice is turned off with its button, and the browser keeps that", async ({ page }) => {
  await page.goto("/#dawn-bell");
  const player = page.locator(".gs-player");
  await expect(page.locator(".gs-voice")).toHaveAttribute("aria-label", "Voice on");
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

test("a game that says nothing aloud has no voice button", async ({ page }) => {
  await page.goto("/#lantern-keeper");
  await expect(page.locator(".gs-player")).toBeVisible();
  await expect(page.locator(".gs-voice")).toHaveCount(0);
});
