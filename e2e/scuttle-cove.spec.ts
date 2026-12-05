// Scuttle Cove in a real browser: two players at once. On a keyboard one holds the arrows and the other W A S D, and
// both crabs move in the same ticks; on a phone lying between two people, two crosses are held by two fingers at once.
// Everything is read from `data-state` on the player.
import { expect, test, type Page } from "@playwright/test";

type Summary = {
  level: number;
  vars: { p1: number; p2: number; rival: boolean; t: number; steps1: number; steps2: number; together: number };
  outcome: { result: string } | null;
};

const summary = async (page: Page): Promise<Summary> => JSON.parse((await page.locator(".gs-player").getAttribute("data-state")) ?? "null");
const button = (page: Page, name: string) => page.locator(".gs-player .gs-button", { hasText: name });
const stick = (page: Page, pad: string) => page.locator(`.gs-player .gs-stick[data-pad="${pad}"]`);

function watch(page: Page): string[] {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(`uncaught: ${error.message}`));
  page.on("console", (message) => {
    if (message.text().includes("GL Driver Message")) return;
    if (message.type() === "error" || message.type() === "warning") problems.push(`${message.type()}: ${message.text()}`);
  });
  page.on("requestfailed", (request) => problems.push(`request failed: ${request.url()}`));
  page.on("response", (response) => {
    if (response.status() >= 400) problems.push(`${response.status()}: ${response.url()}`);
  });
  return problems;
}

async function openGame(page: Page): Promise<void> {
  await page.goto("/#scuttle-cove");
  await expect(page.locator(".gs-title")).toHaveText("Scuttle Cove");
  await expect(page.locator(".gs-player")).toHaveAttribute("data-state", /"level":0/);
}

test("Scuttle Cove: alone, the rival crab walks by itself; for two, the arrows and W A S D move both crabs in the same ticks", async ({ page }) => {
  const problems = watch(page);
  await openGame(page);
  expect((await summary(page)).vars).toMatchObject({ rival: true, p1: 0, p2: 0, t: 0 });
  // Both scores are written large, each at its own end of the flat.
  await expect(page.locator(".gs-player .gs-place-top-right .gs-chip.gs-size-large")).toHaveText("Rival0/5");
  await expect(page.locator(".gs-player .gs-place-bottom-left .gs-chip.gs-size-large")).toHaveText("Coral0/5");

  // Alone: holding one key starts the clock, and the teal crab moves though nobody steers it — W A S D are not the rival's.
  await page.keyboard.down("ArrowLeft");
  await page.keyboard.down("d");
  await expect.poll(async () => (await summary(page)).vars.steps2, { timeout: 15000 }).toBeGreaterThan(0);
  await page.keyboard.up("ArrowLeft");
  await page.keyboard.up("d");
  expect((await summary(page)).vars.steps1).toBeGreaterThan(0);

  // Start again and hand the teal crab to a second player, before the first pearl is taken.
  await page.keyboard.press("r");
  await expect.poll(async () => (await summary(page)).vars.t).toBe(0);
  await button(page, "1 player").click();
  await expect.poll(async () => (await summary(page)).vars.rival).toBe(false);
  await expect(button(page, "2 players")).toBeVisible();
  // The far read-out now names the second player. At a keyboard both sit on one side: nothing is written upside down.
  const farScore = page.locator(".gs-player .gs-place-top-right .gs-chip.gs-size-large");
  await expect(farScore).toHaveText("Teal0/5");
  await expect(farScore).toHaveCSS("transform", "none");

  // Nobody steers: the clock runs on (the press of the button started it) and neither crab moves.
  await expect.poll(async () => (await summary(page)).vars.t, { timeout: 15000 }).toBeGreaterThan(2);
  expect((await summary(page)).vars).toMatchObject({ steps1: 0, steps2: 0 });

  // Both hands at once: coral goes left along the near edge, teal right along the far one. `together` counts the
  // ticks in which both crabs stepped.
  await page.keyboard.down("ArrowLeft");
  await page.keyboard.down("d");
  await expect.poll(async () => (await summary(page)).vars.together, { timeout: 15000 }).toBeGreaterThanOrEqual(2);
  await page.keyboard.up("ArrowLeft");
  await page.keyboard.up("d");
  const both = (await summary(page)).vars;
  expect(both.steps1).toBeGreaterThanOrEqual(2);
  expect(both.steps2).toBeGreaterThanOrEqual(2);

  // One hand alone moves one crab alone: teal comes back while coral stands.
  await page.waitForTimeout(400);
  const still = (await summary(page)).vars;
  await page.keyboard.down("a");
  await expect.poll(async () => (await summary(page)).vars.steps2, { timeout: 15000 }).toBeGreaterThan(still.steps2);
  await page.keyboard.up("a");
  const after = (await summary(page)).vars;
  expect(after.steps1).toBe(still.steps1);
  expect(after.together).toBe(still.together);

  // Each player has a dash of their own, on a key beside their hand: three cells at once (teal faces left, along the open far edge).
  await page.waitForTimeout(400);
  const rested = (await summary(page)).vars;
  await page.keyboard.press("q");
  await expect.poll(async () => (await summary(page)).vars.steps2).toBeGreaterThan(rested.steps2);
  expect((await summary(page)).vars.steps1).toBe(rested.steps1);
  expect(problems, "the page reported problems").toEqual([]);
});

test("Scuttle Cove: on a phone between two people, two crosses are held by two fingers at once, each with its own dash", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  const problems = watch(page);
  await openGame(page);
  // Alone there is one cross, at the near end; the far end has none.
  await expect(stick(page, "one")).toBeVisible();
  await expect(stick(page, "two")).toBeHidden();
  await button(page, "1 player").tap();
  await expect.poll(async () => (await summary(page)).vars.rival).toBe(false);
  await expect(stick(page, "two")).toBeVisible();

  // The board lies between the two crosses and keeps most of the screen's width; nothing is under a cross but the page.
  const board = (await page.locator(".gs-canvas").boundingBox())!;
  const near = (await stick(page, "one").boundingBox())!;
  const far = (await stick(page, "two").boundingBox())!;
  expect(board.width).toBeGreaterThan(330);
  // Its height is what the two crosses and the read-outs leave, which goes by the fonts of the machine.
  expect(board.height).toBeGreaterThan(230);
  expect(far.y + far.height, "the far cross is above the board").toBeLessThanOrEqual(board.y + 1);
  expect(near.y, "the near cross is below the board").toBeGreaterThanOrEqual(board.y + board.height - 1);
  // The far player's dash is in the middle of their cross, written to be read from their side.
  const farDash = stick(page, "two").locator(".gs-button");
  await expect(farDash).toHaveCSS("transform", "matrix(-1, 0, 0, -1, 0, 0)");
  await expect(page.locator(".gs-player .gs-place-top-right .gs-chip.gs-size-large")).toHaveCSS("transform", "matrix(-1, 0, 0, -1, 0, 0)");
  await expect(page.locator(".gs-player .gs-place-bottom-left .gs-chip.gs-size-large")).toHaveCSS("transform", "none");
  const dashBox = (await farDash.boundingBox())!;
  expect(dashBox.x).toBeGreaterThan(far.x);
  expect(dashBox.x + dashBox.width).toBeLessThan(far.x + far.width);
  expect(dashBox.y).toBeGreaterThan(far.y);
  expect(dashBox.y + dashBox.height).toBeLessThan(far.y + far.height);

  // Teal's dash: three cells down the middle, and coral has not moved.
  await farDash.tap();
  await expect.poll(async () => (await summary(page)).vars.steps2).toBe(3);
  expect((await summary(page)).vars.steps1).toBe(0);

  // Two fingers, one on each cross, down at the same time and held: real touches, sent through the browser's own input.
  const centre = async (pad: string, dir: string) => {
    const box = (await stick(page, pad).locator(`.gs-pad-${dir}`).boundingBox())!;
    return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
  };
  const fingers = [
    { ...(await centre("one", "left")), id: 1 },
    { ...(await centre("two", "right")), id: 2 },
  ];
  const client = await context.newCDPSession(page);
  await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers });
  await expect.poll(async () => (await summary(page)).vars.together, { timeout: 15000 }).toBeGreaterThanOrEqual(2);
  // One finger lifts; the other is still down and still steers.
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [fingers[0]!] });
  await page.waitForTimeout(400);
  const lifted = (await summary(page)).vars;
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  expect(lifted.steps1).toBeGreaterThanOrEqual(2);
  expect(lifted.steps2).toBeGreaterThanOrEqual(2);
  // With both lifted nobody moves any more.
  await page.waitForTimeout(400);
  const rest = (await summary(page)).vars;
  await page.waitForTimeout(500);
  const later = (await summary(page)).vars;
  expect([later.steps1, later.steps2]).toEqual([rest.steps1, rest.steps2]);
  expect(later.t, "the clock runs on").toBeGreaterThan(rest.t);
  expect(problems, "the page reported problems").toEqual([]);
  await context.close();
});
