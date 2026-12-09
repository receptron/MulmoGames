// The reader's language: the browser's own, a choice in the footer that the browser keeps, and `?lang=` over both.
import { expect, test } from "@playwright/test";

const KEPT_KEY = "mulmogames.language";

test.describe("in an English browser", () => {
  test.use({ locale: "en-US" });

  test("a language chosen in the footer of the front page is kept and spoken by the make page", async ({ page }) => {
    await page.goto("/");
    const pick = page.locator(".lang-footer .lang-pick");
    await expect(pick).toHaveValue("en");
    await Promise.all([page.waitForEvent("load"), pick.selectOption("ja")]);
    expect(await page.evaluate((key) => localStorage.getItem(key), KEPT_KEY)).toBe("ja");

    await page.goto("/make");
    await expect(page.locator("h1")).toContainText("ゲームを作る");
    await expect(page.locator("html")).toHaveAttribute("lang", "ja");
    await expect(page.locator(".lang-pick")).toHaveValue("ja");
  });

  test("?lang= is over the choice kept, and choosing again takes it out of the address", async ({ page }) => {
    await page.goto("/make");
    await page.evaluate((key) => localStorage.setItem(key, "ja"), KEPT_KEY);
    await page.goto("/make?lang=en");
    await expect(page.locator("h1")).toContainText("Make a game");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");

    await Promise.all([page.waitForEvent("load"), page.locator(".lang-pick").selectOption("ja")]);
    expect(new URL(page.url()).searchParams.has("lang")).toBe(false);
    await expect(page.locator("h1")).toContainText("ゲームを作る");
  });

  test("a browser that keeps nothing carries the choice in the address", async ({ page }) => {
    await page.addInitScript(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException("kept nowhere", "QuotaExceededError");
      };
    });
    await page.goto("/make");
    await Promise.all([page.waitForEvent("load"), page.locator(".lang-pick").selectOption("ja")]);
    expect(new URL(page.url()).searchParams.get("lang")).toBe("ja");
    await expect(page.locator("h1")).toContainText("ゲームを作る");
  });
});

test.describe("in a Japanese browser", () => {
  test.use({ locale: "ja-JP" });

  test("the shell around a game speaks Japanese, and English where English was chosen", async ({ page }) => {
    await page.goto("/#lantern-keeper");
    const player = page.locator(".gs-player");
    await expect(player.locator(".gs-help-title")).toHaveText("遊び方");
    await expect(player.getByRole("button", { name: /^元に戻す/ })).toBeVisible();
    await expect(player.getByRole("button", { name: /^やり直す/ })).toBeVisible();

    await page.goto("/?lang=en#lantern-keeper");
    await expect(player.locator(".gs-help-title")).toHaveText("How to play");
    await expect(player.getByRole("button", { name: /^Undo/ })).toBeVisible();
  });

  test("the front page speaks Japanese, its markup included, and says so in <html lang>", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("lang", "ja");
    await expect(page.locator("#all-games-heading")).toHaveText("すべてのゲーム");
    await expect(page.locator(".hub-top .tag")).toContainText("自分で作る");
    await expect(page.locator("#daily-hub h2")).toHaveText("今日のチャレンジ");
    await expect(page.locator("#daily-hub .hub-card-state").first()).toHaveText("今日の問題に挑戦 →");

    await page.goto("/?lang=en");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator("#all-games-heading")).toHaveText("All Games");
  });

  test("the make page speaks Japanese with nothing chosen", async ({ page }) => {
    await page.goto("/make");
    await expect(page.locator("h1")).toContainText("ゲームを作る");
    await expect(page.locator(".lang-pick")).toHaveValue("ja");
  });
});
