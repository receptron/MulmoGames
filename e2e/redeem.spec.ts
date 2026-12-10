// Points turned into something (share/redeem.ts), as the pages show it: somebody signed in sees what they have on
// the make page and asks for something; the keeper sees to it on theirs. The service runs here, in the test.
import { createHash } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { handle, type Env } from "../share/api.ts";
import { database } from "../tests/sqlite.ts";

const DAY = 86_400_000;
const session = "s".repeat(40);

/** A site with signing in and somebody signed in, who has earned points: 120 long ago, 30 yesterday. */
async function site(page: Page, rewards?: string) {
  const db = database();
  const at = new Date().toISOString();
  db.raw
    .prepare("INSERT INTO users (id, handle, handle_lower, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run("user000000000001", "hazel_x", "hazel_x", "Hazel", at, at);
  db.raw
    .prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
    .run(createHash("sha256").update(session).digest("hex"), "user000000000001", 4_102_444_800, at);
  const earn = db.raw.prepare(
    "INSERT INTO point_ledger (id, user_id, bucket, game_id, kind, source_key, delta, status, created_at) VALUES (?, 'user000000000001', 'creator', 'g1', 'earn_like', ?, ?, 'pending', ?)",
  );
  earn.run("row1", "like:1", 120, new Date(Date.now() - 30 * DAY).toISOString());
  earn.run("row2", "like:2", 30, new Date(Date.now() - DAY).toISOString());
  // (Whoever is signed in here is also one of the site's keepers: the account X numbers 9001.)
  db.raw
    .prepare("INSERT INTO identities (provider, provider_sub, provider_created_at, user_id, created_at) VALUES ('x', '9001', '2015-01-01T00:00:00.000Z', ?, ?)")
    .run("user000000000001", at);
  const env: Env = { SCORES: db, X_CLIENT_ID: "client-id", ADMIN_X_IDS: "9001", ...(rewards ? { REDEEM_REWARDS: rewards } : {}) };
  await page.route(/\/api\//, async (route) => {
    const request = route.request();
    const body = request.postData();
    const headers = { ...request.headers(), cookie: `__Host-mg_session=${session}` };
    const response = await handle(new Request(request.url(), { method: request.method(), headers, ...(body === null ? {} : { body }) }), env);
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  return db.raw;
}

test("a site that offers nothing shows what somebody has, and nothing to ask for", async ({ page }) => {
  await site(page);
  await page.goto("/make?lang=en");
  await expect(page.locator("#points-line")).toHaveText("Creator points: 150 (120 can be spent, 30 waiting) · Player points: 0");
  await expect(page.locator("#points")).toContainText("wait 14 days");
  await expect(page.locator("#rewards")).toHaveCount(0);
});

test("somebody asks for something with points that have waited, and the keeper sees to it", async ({ page }) => {
  const raw = await site(
    page,
    JSON.stringify([
      { id: "card-100", label: "Gift card, small", points: 100 },
      { id: "card-140", label: "Gift card, large", points: 140 },
    ]),
  );
  await page.goto("/make?lang=en");
  await expect(page.locator("#points-line")).toContainText("120 can be spent");
  // What the ripe points do not reach cannot be pressed.
  await expect(page.locator('#rewards [data-reward="card-140"]')).toBeDisabled();
  page.once("dialog", (dialog) => {
    expect(dialog.message()).toBe("Ask for “Gift card, small” for 100 points? The points are held at once.");
    void dialog.accept();
  });
  await page.locator('#rewards [data-reward="card-100"]').click();
  await expect(page.locator("#points-line")).toHaveText("Creator points: 50 (20 can be spent, 30 waiting) · Player points: 0");
  await expect(page.locator("#redemptions li")).toHaveCount(1);
  await expect(page.locator("#redemptions li")).toContainText("Gift card, small — 100 · waiting to be seen to");
  await expect(page.locator('#rewards [data-reward="card-100"]')).toBeDisabled();
  expect(raw.prepare("SELECT kind, delta FROM point_ledger WHERE kind LIKE 'redeem%'").all()).toEqual([{ kind: "redeem_hold", delta: -100 }]);

  // The keeper's page: it is there to be seen to, and is refused with a word.
  await page.goto("/admin");
  const waiting = page.locator("#asked li");
  await expect(waiting).toHaveCount(1);
  await expect(waiting).toContainText("@hazel_x · Gift card, small — 100 points · requested");
  await waiting.locator("input").fill("Not offered where you are.");
  page.once("dialog", (dialog) => void dialog.accept());
  await waiting.locator('[data-status="rejected"]').click();
  await expect(page.locator("#asked li")).toHaveText("Nothing is waiting.");

  // Back on their page the points are theirs again, and they are told why.
  await page.goto("/make?lang=en");
  await expect(page.locator("#points-line")).toContainText("Creator points: 150 (120 can be spent");
  await expect(page.locator("#redemptions li")).toContainText("not given: the points are yours again");
  await expect(page.locator("#redemptions li")).toContainText("Not offered where you are.");
});
