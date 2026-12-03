// Plays each game in a real browser, through real keys, clicks and drags. What the headless tests
// cannot see is checked here: the page loads without errors, WebGL draws something, pointer
// positions land on the right cells, and the win screen leads to the next level.
import { expect, test, type Page } from "@playwright/test";

type Summary = { level: number; vars: Record<string, number>; outcome: { result: string } | null; width: number; height: number; entities: number };

const summary = async (page: Page): Promise<Summary> => JSON.parse((await page.locator(".gs-player").getAttribute("data-state")) ?? "null");

/** The centre of a board cell in page pixels: the inverse of the renderer's camera fit. */
async function cellPoint(page: Page, x: number, y: number): Promise<[number, number]> {
  const { width, height } = await summary(page);
  const box = (await page.locator(".gs-canvas").boundingBox())!;
  const scale = Math.max((width + 1.2) / box.width, (height + 1.2) / box.height);
  return [box.x + box.width / 2 + (x + 0.5 - width / 2) / scale, box.y + box.height / 2 + (y + 0.5 - height / 2) / scale];
}

async function drag(page: Page, x: number, y: number, dx: number): Promise<void> {
  const [px, py] = await cellPoint(page, x, y);
  await page.mouse.move(px, py);
  await page.mouse.down();
  await page.mouse.move(px + dx, py, { steps: 4 });
  await page.mouse.up();
}

/** How many different colours the WebGL canvas shows, read in the frame it was drawn. */
const coloursDrawn = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        requestAnimationFrame(() => {
          const source = document.querySelector<HTMLCanvasElement>(".gs-canvas")!;
          const copy = document.createElement("canvas");
          copy.width = source.width;
          copy.height = source.height;
          const context = copy.getContext("2d")!;
          context.drawImage(source, 0, 0);
          const { data } = context.getImageData(0, 0, copy.width, copy.height);
          const seen = new Set<number>();
          for (let i = 0; i < data.length; i += 4 * 97) seen.add((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!);
          resolve(seen.size);
        });
      }),
  );

let problems: string[];

test.beforeEach(({ page }) => {
  problems = [];
  page.on("pageerror", (error) => problems.push(`uncaught: ${error.message}`));
  page.on("console", (message) => {
    // The software GPU of a headless browser reports how fast it is ("GPU stall due to ReadPixels"); that says nothing about the page.
    if (message.text().includes("GL Driver Message")) return;
    if (message.type() === "error" || message.type() === "warning") problems.push(`${message.type()}: ${message.text()}`);
  });
  page.on("requestfailed", (request) => problems.push(`request failed: ${request.url()}`));
  page.on("response", (response) => {
    if (response.status() >= 400) problems.push(`${response.status()}: ${response.url()}`);
  });
});

test.afterEach(() => {
  expect(problems, "the page reported problems").toEqual([]);
});

async function open(page: Page, id: string, title: string): Promise<void> {
  await page.goto(`/#${id}`);
  await expect(page.locator(".gs-title")).toHaveText(title);
  await expect(page.locator(".gs-player")).toHaveAttribute("data-state", /"level":0/);
}

test("the playground lists every game and draws the first one", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#games button strong")).toHaveText(["Glowroot", "Lantern Keeper", "Mosaic Drop", "Pebble Pop"]);
  await expect(page.locator("#games button.active strong")).toHaveText("Glowroot");
  expect(await coloursDrawn(page), "the canvas should show soil, vines, tendrils, seeds and the sprite").toBeGreaterThanOrEqual(5);
  await page.locator("#games button", { hasText: "Pebble Pop" }).click();
  await expect(page.locator(".gs-title")).toHaveText("Pebble Pop");
  await expect(page).toHaveURL(/#pebble-pop$/);
});

test("Glowroot: the clock waits for the first key, then a held key keeps the sprite running", async ({ page }) => {
  await open(page, "glowroot", "Glowroot");
  await page.waitForTimeout(600);
  expect((await summary(page)).vars, "no tick before the player touches a key").toEqual({ seeds: 0, phase: 0 });

  // Held right along the bottom corridor: the sprite runs over the seed six cells away.
  await page.keyboard.down("ArrowRight");
  await expect(page.locator(".gs-hud")).toContainText("Gathered1", { timeout: 5000 });
  await page.keyboard.up("ArrowRight");
  await expect(page.locator(".gs-hud")).toContainText("Seeds left2");
  await expect(page.getByRole("button", { name: "Dig left (Q)" })).toBeVisible();

  await page.keyboard.press("r");
  await expect(page.locator(".gs-hud")).toContainText("Gathered0");
  await page.waitForTimeout(600);
  expect((await summary(page)).vars, "restart stops the clock until the next key").toEqual({ seeds: 0, phase: 0 });
});

test("Lantern Keeper: keys move the keeper, undo steps back, winning leads to the next level", async ({ page }) => {
  await open(page, "lantern-keeper", "Lantern Keeper");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".gs-hud")).toContainText("Moves1");
  await page.keyboard.press("z");
  await expect(page.locator(".gs-hud")).toContainText("Moves0");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("r");
  await expect(page.locator(".gs-hud")).toContainText("Moves0");

  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("d");
  await expect(page.locator(".gs-result")).toHaveText("Level complete");
  await expect(page.locator(".gs-hud")).toContainText("Lit1 / 1");
  expect((await summary(page)).outcome?.result).toBe("win");

  await page.keyboard.press("ArrowLeft");
  expect((await summary(page)).vars.moves, "a finished level takes no more moves").toBe(2);

  await page.getByRole("button", { name: "Next level" }).click();
  await expect(page.locator(".gs-levels")).toHaveValue("1");
  await expect(page.locator(".gs-overlay")).toBeHidden();
  expect(await summary(page)).toMatchObject({ level: 1, vars: { moves: 0 }, outcome: null });
});

test("Pebble Pop: a click removes the cluster under the pointer and scores it", async ({ page }) => {
  await open(page, "pebble-pop", "Pebble Pop");
  const before = await summary(page);
  expect(before).toMatchObject({ entities: 24, vars: { score: 0, goal: 100 } });

  await page.mouse.click(...(await cellPoint(page, 2, 0)));
  await expect(page.locator(".gs-hud")).toContainText("Score12");
  await expect(page.locator(".gs-hud")).toContainText("Pebbles20");

  // An empty cell: nothing to select.
  await page.mouse.click(...(await cellPoint(page, 2, 0)));
  expect((await summary(page)).vars.score).toBe(12);

  await page.getByRole("button", { name: "Undo (Z)" }).click();
  await expect(page.locator(".gs-hud")).toContainText("Pebbles24");
  expect(await coloursDrawn(page)).toBeGreaterThanOrEqual(5);
});

test("Mosaic Drop: dragging slides a tile; the last pair vanishes and the level is won", async ({ page }) => {
  await open(page, "mosaic-drop", "Mosaic Drop");
  expect(await summary(page)).toMatchObject({ entities: 20, vars: { moves: 0 } });

  // Up is not a direction this game accepts, and a wall is not a tile.
  const [px, py] = await cellPoint(page, 1, 2);
  await page.mouse.move(px, py);
  await page.mouse.down();
  await page.mouse.move(px, py - 60, { steps: 4 });
  await page.mouse.up();
  await drag(page, 0, 2, 60);
  expect((await summary(page)).vars.moves).toBe(0);

  await drag(page, 1, 2, 60);
  await expect(page.locator(".gs-hud")).toContainText("Moves1");
  await drag(page, 2, 2, 60);
  await drag(page, 3, 2, 60);
  await expect(page.locator(".gs-result")).toHaveText("Level complete");
  expect(await summary(page)).toMatchObject({ entities: 18, vars: { moves: 3 }, outcome: { result: "win" } });
});

test("every level of every game opens from the level picker", async ({ page }) => {
  for (const id of ["glowroot", "lantern-keeper", "mosaic-drop", "pebble-pop"]) {
    await page.goto(`/#${id}`);
    await page.reload();
    const count = await page.locator(".gs-levels option").count();
    expect(count).toBeGreaterThanOrEqual(4);
    for (let i = 0; i < count; i++) {
      await page.locator(".gs-levels").selectOption(String(i));
      await expect(page.locator(".gs-player")).toHaveAttribute("data-state", new RegExp(`"level":${i},`));
      expect((await summary(page)).outcome, `${id} level ${i + 1} must not start already finished`).toBeNull();
    }
  }
});
