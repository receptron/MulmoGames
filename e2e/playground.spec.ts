// Plays each game in a real browser, through real keys, clicks and drags. What the headless tests
// cannot see is checked here: the page loads without errors, WebGL draws something, pointer
// positions land on the right cells, and the win screen leads to the next level.
import { expect, test, type Page } from "@playwright/test";

type Summary = {
  map: string;
  messages: number;
  level: number;
  vars: Record<string, number>;
  outcome: { result: string } | null;
  width: number;
  height: number;
  entities: number;
  follow?: { x: number; y: number };
  models?: number;
  textures?: number;
};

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

test.beforeEach(async ({ page }) => {
  problems = [];
  // The build under test is served without the site's service. A game with a board of scores asks for it when a play
  // ends (Pebble Pop): it is answered as a site that keeps none answers, and plays on (e2e/leaderboard.spec.ts has one).
  await page.route(/\/api\/scores\//, (route) => route.fulfill({ json: { kept: false } }));
  page.on("pageerror", (error) => problems.push(`uncaught: ${error.message}`));
  page.on("console", (message) => {
    // The software GPU of a headless browser reports how fast it is ("GPU stall due to ReadPixels"); that says nothing about the page.
    if (message.text().includes("GL Driver Message")) return;
    // No test reaches the internet, so a game with spoken lines finds no voice: it says so and plays on (e2e/voice.spec.ts).
    if (message.text().includes("no voice this time") || message.text().includes("ERR_NAME_NOT_RESOLVED")) return;
    if (message.type() === "error" || message.type() === "warning") problems.push(`${message.type()}: ${message.text()}`);
  });
  page.on("requestfailed", (request) => {
    // A page left while the voice was on its way (it is begun as a game with spoken lines is opened): what was being
    // fetched of the synthesizer is given up, which is no failure of the page's.
    if (request.failure()?.errorText === "net::ERR_ABORTED" && /\/assets\/(ort|speech-worker)[^/]*$|\/api\/voice\//.test(new URL(request.url()).pathname))
      return;
    if (!request.url().startsWith("https://huggingface.co/receptron/yomiscript-kokoro/")) problems.push(`request failed: ${request.url()}`);
  });
  page.on("response", (response) => {
    // The voice asks the site for its model first (share/voice.ts), and here there is no service behind the pages.
    if (response.status() === 404 && new URL(response.url()).pathname.startsWith("/api/voice/")) return;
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
  await expect(page.locator("#games button strong")).toHaveText([
    "Backroom Blackjack",
    "Backroom Draw Poker",
    "Bramble Patch",
    "The Dawn Bell",
    "Dripstone Chimes",
    "Fernwick Glasshouse",
    "霧笛の夜",
    "Frost Bowl",
    "Glassworks",
    "Glowroot",
    "Grove Doubles",
    "Harbour Fresco",
    "Hearthfrost",
    "Ivory Pairs",
    "Ivy Trail",
    "Juniper Hop",
    "Kiln Hollow",
    "Lantern Keeper",
    "Larkspur Rally",
    "Letter Loom",
    "Millrace",
    "Mosaic Drop",
    "Moth Watch",
    "Ninefold",
    "Orchard Tumble",
    "Pantry Run",
    "Pebble Pop",
    "Rime Road",
    "Rustvault",
    "Saltmarsh Patience",
    "Scuttle Cove",
    "Stoneloft",
    "Stormglass Run",
    "Thimble Sampler",
    "Thistle Drift",
    "Yewgate",
  ]);
  await page.locator("#games button", { hasText: "Bramble Patch" }).click();
  await expect(page.locator(".gs-title")).toHaveText("Bramble Patch");
  // No left sidebar while playing: the hub is hidden and the back button returns to it.
  await expect(page.locator("#games")).toBeHidden();
  expect(await coloursDrawn(page), "the canvas should show the lawn and the board around it").toBeGreaterThanOrEqual(5);
  await page.locator(".gs-back").click();
  await expect(page.locator("#games")).toBeVisible();
  await page.locator("#games button", { hasText: "Pebble Pop" }).click();
  await expect(page.locator(".gs-title")).toHaveText("Pebble Pop");
  await expect(page).toHaveURL(/#pebble-pop$/);
});

test("The Dawn Bell: the map scrolls with the hero, talk opens a message, and a door leads to another map", async ({ page }) => {
  await open(page, "dawn-bell", "The Dawn Bell");
  expect(await summary(page)).toMatchObject({ map: "village", width: 20, height: 14, messages: 0 });
  // Its pictures load from sprite sheets; pixel art has far more colours than the flat shapes did.
  await expect(page.locator(".gs-player")).toHaveAttribute("data-state", /"sheets":\["hero","terrain","things"\]/);
  expect(await coloursDrawn(page), "the village should be drawn from its sprite sheets").toBeGreaterThanOrEqual(20);
  const canvas = (await page.locator(".gs-canvas").boundingBox())!;
  expect(canvas.width / canvas.height, "the page must be wide enough for this check").toBeGreaterThan(15 / 11);

  // The camera shows 15 × 11 cells of a 20 × 14 village: the hero, at the bottom, is drawn below the middle.
  const heroOnScreen = () =>
    page.evaluate(() => {
      const state = JSON.parse(document.querySelector<HTMLElement>(".gs-player")!.dataset.state!);
      return state.follow as { x: number; y: number };
    });
  expect(await heroOnScreen()).toEqual({ x: 9, y: 10 });

  // Up to the square, left to the elder: walking into her opens the talk.
  for (const key of ["ArrowUp", "ArrowUp", "ArrowUp", "ArrowUp"]) await page.keyboard.press(key);
  for (const key of ["ArrowLeft", "ArrowLeft", "ArrowLeft", "ArrowLeft"]) await page.keyboard.press(key);
  await expect(page.locator(".gs-dialog")).toBeVisible();
  await expect(page.locator(".gs-who")).toHaveText("Elder Maren");
  await page.keyboard.press("ArrowRight");
  expect(await heroOnScreen(), "no walking while a message shows").toEqual({ x: 6, y: 6 });
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(page.locator(".gs-text")).toHaveText("You received the Hollow key.");
  await page.locator(".gs-dialog").click();
  await expect(page.locator(".gs-dialog")).toBeHidden();
  await expect(page.locator(".gs-player")).toContainText("Keys1");

  // The smith asks a question: Down then Enter picks the second choice, which the hero cannot afford.
  for (const key of ["ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight", "ArrowDown", "ArrowDown", "ArrowDown"])
    await page.keyboard.press(key);
  await expect(page.locator(".gs-choice")).toHaveText(["A blade (30 gold)", "A herb (8 gold)", "Nothing today"]);
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".gs-picked")).toHaveText("A herb (8 gold)");
  await page.keyboard.press("Enter");
  await expect(page.locator(".gs-text")).toHaveText("Not enough gold for that.");
  await page.keyboard.press("Enter");

  // Out of the south gate: another, larger map.
  for (const key of ["ArrowLeft", "ArrowLeft", "ArrowLeft", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown"]) await page.keyboard.press(key);
  await expect(page.locator(".gs-player")).toHaveAttribute("data-state", /"map":"valley"/);
  expect(await summary(page)).toMatchObject({ map: "valley", width: 36, height: 24 });
  expect(await heroOnScreen()).toEqual({ x: 6, y: 8 });
  expect(await coloursDrawn(page)).toBeGreaterThanOrEqual(4);
});

test("Glowroot: the clock waits for the first key, then a held key keeps the sprite running", async ({ page }) => {
  await open(page, "glowroot", "Glowroot");
  await page.waitForTimeout(600);
  expect((await summary(page)).vars, "no tick before the player touches a key").toEqual({ seeds: 0, phase: 0 });

  // Held right along the bottom corridor: the sprite runs over the seed six cells away.
  await page.keyboard.down("ArrowRight");
  await expect(page.locator(".gs-player")).toContainText("Gathered1", { timeout: 5000 });
  await page.keyboard.up("ArrowRight");
  await expect(page.locator(".gs-player")).toContainText("Seeds left2");
  await expect(page.getByRole("button", { name: "Dig left (Q)" })).toBeVisible();

  await page.keyboard.press("r");
  await expect(page.locator(".gs-player")).toContainText("Gathered0");
  await page.waitForTimeout(600);
  expect((await summary(page)).vars, "restart stops the clock until the next key").toEqual({ seeds: 0, phase: 0 });
});

test("Lantern Keeper: keys move the keeper, undo steps back, winning leads to the next level", async ({ page }) => {
  await open(page, "lantern-keeper", "Lantern Keeper");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".gs-player")).toContainText("Moves1");
  await page.keyboard.press("z");
  await expect(page.locator(".gs-player")).toContainText("Moves0");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("r");
  await expect(page.locator(".gs-player")).toContainText("Moves0");

  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("d");
  await expect(page.locator(".gs-result")).toHaveText("Level complete");
  await expect(page.locator(".gs-player")).toContainText("Lit1 / 1");
  expect((await summary(page)).outcome?.result).toBe("win");

  await page.keyboard.press("ArrowLeft");
  expect((await summary(page)).vars.moves, "a finished level takes no more moves").toBe(2);

  await page.getByRole("button", { name: "Next level" }).click();
  await expect(page.locator(".gs-levels")).toHaveValue("1");
  await expect(page.locator(".gs-overlay")).toBeHidden();
  expect(await summary(page)).toMatchObject({ level: 1, vars: { moves: 0 }, outcome: null });
});

test("Lantern Keeper: solving a level completes cleanly with no high-score clutter", async ({ page }) => {
  await open(page, "lantern-keeper", "Lantern Keeper");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".gs-result")).toHaveText("Level complete");
  await expect(page.locator(".gs-overlay .gs-best")).toHaveCount(0);
  expect((await page.locator(".gs-player").getAttribute("data-share"))!.split("\n")[1]).toBe("Every lantern lit in 2 moves (1 pushes)");
});

test("Pebble Pop: a beach is dealt anew, a click scores its cluster, and the play ends with a best kept", async ({ page }) => {
  // A whole play, click by click: longer than the other tests.
  test.setTimeout(90_000);
  await open(page, "pebble-pop", "Pebble Pop");
  // The second beach is small: eight by six, three colours, a different deal on every play.
  await page.locator(".gs-levels").selectOption("1");
  await expect(page.locator(".gs-player")).toHaveAttribute("data-state", /"level":1/);
  expect(await summary(page)).toMatchObject({ entities: 48, vars: { score: 0 } });
  // The score is where the game put it, over the board, not in the bar above.
  await expect(page.locator(".gs-place-top .gs-chip.gs-size-large")).toContainText("Score0");
  await expect(page.locator(".gs-header .gs-chip")).toHaveCount(0);

  // The deal is by chance, so no one row is sure to hold a cluster: the beach is searched from the bottom up, and the
  // first click that scores says how large its cluster was. (A beach of three colours with no cluster at all would
  // already be over.)
  let first = 0;
  for (let y = 5; y >= 0 && first === 0; y--) {
    for (let x = 0; x < 8 && first === 0; x++) {
      await page.mouse.click(...(await cellPoint(page, x, y)));
      // The pebbles are shown falling before the state is written: wait for the move to be over.
      await page.waitForTimeout(400);
      first = Number((await summary(page)).vars.score);
    }
  }
  expect(first).toBeGreaterThan(0);
  const taken = 48 - (await summary(page)).entities;
  expect(first).toBe(taken * (taken - 1));
  await expect(page.locator(".gs-place-top")).toContainText(`Score${first}`);
  // A move is not taken back: there is no Undo, and Z changes nothing.
  await expect(page.getByRole("button", { name: "Undo (Z)" })).toHaveCount(0);
  await page.keyboard.press("z");
  expect(Number((await summary(page)).vars.score)).toBe(first);
  expect(await coloursDrawn(page)).toBeGreaterThanOrEqual(4);

  // Played out: every cell is clicked until no cluster is left. Nothing is won or lost; the score is kept as the best.
  // The end is looked for before every click: a click after it would land on the overlay.
  const over = async () => (await summary(page)).outcome !== null;
  const points: [number, number][] = [];
  for (let y = 5; y >= 0; y--) for (let x = 0; x < 8; x++) points.push(await cellPoint(page, x, y));
  for (let pass = 0; pass < 12 && !(await over()); pass++) {
    for (const point of points) if (!(await over())) await page.mouse.click(...point);
  }
  await expect.poll(async () => (await summary(page)).outcome?.result).toBe("end");
  const end = await summary(page);
  await expect(page.locator(".gs-overlay")).toContainText("Game over");
  await expect(page.locator(".gs-overlay")).toContainText(`${end.vars.score} points`);
  // "New best", as a rule; simply the best if this score was already reached.
  await expect(page.locator(".gs-overlay .gs-best")).toHaveText(new RegExp(`^(New best|Best): ${end.vars.score}$`));
  // The play is over for good: the overlay offers no way to take the last move back.
  await expect(page.getByRole("button", { name: "Undo last move" })).toHaveCount(0);
  // R deals a new beach; the best stays.
  await page.keyboard.press("r");
  expect(await summary(page)).toMatchObject({ entities: 48, vars: { score: 0 }, outcome: null });
  await expect(page.locator(".gs-player")).toContainText(`Best${end.vars.score}`);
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
  await expect(page.locator(".gs-player")).toContainText("Moves1");
  await drag(page, 2, 2, 60);
  await drag(page, 3, 2, 60);
  await expect(page.locator(".gs-result")).toHaveText("Level complete");
  expect(await summary(page)).toMatchObject({ entities: 18, vars: { moves: 3 }, outcome: { result: "win" } });
});

test("Juniper Hop: a held key runs, a held jump goes high, and the view scrolls along", async ({ page }) => {
  await open(page, "juniper-hop", "Juniper Hop");
  expect((await summary(page)).follow).toEqual({ x: 2, y: 9 });
  await page.keyboard.down("ArrowRight");
  await expect.poll(async () => (await summary(page)).vars.far, { timeout: 5000 }).toBeGreaterThanOrEqual(4);
  // Held, the jump goes to its full height: well over two cells.
  await page.keyboard.down("Space");
  await expect.poll(async () => (await summary(page)).follow!.y, { timeout: 3000, intervals: [30] }).toBeLessThan(7);
  await page.keyboard.up("Space");
  await page.keyboard.up("ArrowRight");
  const at = (await summary(page)).follow!;
  expect(at.x % 1, "a body moves freely, not a cell at a time").not.toBe(0);
  await expect(page.getByRole("button", { name: "Jump (Space)" })).toBeVisible();
});

test("Moth Watch: a spark flies up from the keeper and takes a moth out of the rank", async ({ page }) => {
  await open(page, "moth-watch", "Moth Watch");
  await expect(page.locator(".gs-player")).toContainText("Moths14");
  // One step left, out from under the paper shade, then fire.
  await page.keyboard.press("ArrowLeft");
  await expect.poll(async () => (await summary(page)).vars.beat, { timeout: 3000 }).toBeGreaterThan(0);
  await page.keyboard.press("Space");
  await expect(page.locator(".gs-player")).toContainText("Moths13", { timeout: 5000 });
  await expect(page.locator(".gs-player")).toContainText("Score10");
});

test("Stoneloft: a piece turns, slides and drops, and the next one arrives", async ({ page }) => {
  await open(page, "stoneloft", "Stoneloft");
  const before = (await summary(page)).entities;
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Space");
  await expect.poll(async () => (await summary(page)).entities, { timeout: 3000 }).toBeGreaterThan(before);
  await expect(page.getByRole("button", { name: "Turn (X)" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Drop (Space)" })).toBeVisible();
});

test("Grove Doubles: a key slides every stone, a new one appears, and no move is taken back", async ({ page }) => {
  await open(page, "grove-doubles", "Grove Doubles");
  expect(await summary(page)).toMatchObject({ entities: 2, vars: { moves: 0, best: 2 } });
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator(".gs-player")).toContainText("Moves1");
  expect((await summary(page)).entities).toBe(3);
  // Scores are kept of this game: there is no Undo, and Z changes nothing.
  await expect(page.getByRole("button", { name: "Undo (Z)" })).toHaveCount(0);
  await page.keyboard.press("z");
  await expect(page.locator(".gs-player")).toContainText("Moves1");
  expect((await summary(page)).entities).toBe(3);
});

test("Harbour Fresco: a click slides a piece into the gap, and so does an arrow key", async ({ page }) => {
  await open(page, "harbour-fresco", "Harbour Fresco");
  await page.locator(".gs-levels").selectOption("2");
  await expect(page.locator(".gs-player")).toContainText("Moves0");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowDown");
  const moved = Number((await summary(page)).vars.moves);
  expect(moved, "at least one of the four keys has a piece to push").toBeGreaterThanOrEqual(1);
  await page.keyboard.press("z");
  await expect(page.locator(".gs-player")).toContainText(`Moves${moved - 1}`);
});

test("Harbour Fresco: the Numbers button writes each piece's number on it", async ({ page }) => {
  await open(page, "harbour-fresco", "Harbour Fresco");
  await page.getByRole("button", { name: "Numbers (N)" }).click();
  await expect.poll(async () => (await summary(page)).vars.numbers).toBe(1);
  await page.keyboard.press("n");
  await expect.poll(async () => (await summary(page)).vars.numbers).toBe(0);
});

test("Lantern Keeper: a bench two cells wide is pushed as one piece on the way to winning", async ({ page }) => {
  await open(page, "lantern-keeper", "Lantern Keeper");
  await page.locator(".gs-levels").selectOption("8");
  await expect(page.locator(".gs-player")).toHaveAttribute("data-state", /"level":8,/);
  const keys = { u: "ArrowUp", d: "ArrowDown", l: "ArrowLeft", r: "ArrowRight" } as const;
  for (const step of "urdrrdrullllddrulurrrrrdru") {
    const before = (await summary(page)).vars.moves;
    await page.keyboard.press(keys[step as keyof typeof keys]);
    await expect.poll(async () => (await summary(page)).vars.moves, `step ${step}`).not.toBe(before);
  }
  await expect(page.locator(".gs-overlay")).toContainText("Level complete");
});

test("Glassworks: the marble waits on the tray, is served, and breaks a pane", async ({ page }) => {
  await open(page, "glassworks", "Glassworks");
  await expect(page.locator(".gs-player")).toContainText("Panes27");
  await page.keyboard.press("Space");
  await expect.poll(async () => (await summary(page)).vars.score, { timeout: 8000 }).toBeGreaterThanOrEqual(10);
  await expect(page.getByRole("button", { name: "Serve (Space)" })).toBeVisible();
});

test("Ivory Pairs: two open tiles with the same picture are taken away by two clicks", async ({ page }) => {
  await open(page, "ivory-pairs", "Ivory Pairs");
  const before = await summary(page);
  expect(before.entities).toBe(38);
  // The upper layer lies half a tile across the lower one, so its tiles stand between cells. In the first
  // layout two fives of circles are open at (5, 1.17) and (1, 2.5).
  await page.mouse.click(...(await cellPoint(page, 5, 1.1667)));
  await page.mouse.click(...(await cellPoint(page, 1, 2.5)));
  await expect(page.locator(".gs-player")).toContainText("Tiles36");
  // A tile shut in on both sides stays where it is.
  await page.mouse.click(...(await cellPoint(page, 2, 1.1667)));
  await page.mouse.click(...(await cellPoint(page, 3, 1.1667)));
  await expect(page.locator(".gs-player")).toContainText("Tiles36");
  await page.keyboard.press("z");
  await expect(page.locator(".gs-player")).toContainText("Tiles38");
  // A tile is taller than it is wide: a click well above its middle, near its left edge, still takes it.
  // (1, 3.83) and (4, 3.83) are two sevens of bamboo.
  const [x, y] = await cellPoint(page, 1, 3.8333);
  const [nx] = await cellPoint(page, 2, 3.8333);
  const cellSize = nx - x;
  await page.mouse.click(x - cellSize * 0.4, y - cellSize * 0.55);
  await page.mouse.click(...(await cellPoint(page, 4, 3.8333)));
  await expect(page.locator(".gs-player")).toContainText("Tiles36");
  // A finger that slides from a tile of one layer to a tile of the other goes between places that are not whole
  // cells apart: the page must stay alive, and the next click still be heard.
  await page.mouse.move(...(await cellPoint(page, 5.5, 4.5)));
  await page.mouse.down();
  await page.mouse.move(...(await cellPoint(page, 5, 2.5)), { steps: 6 });
  await page.mouse.up();
  await page.keyboard.press("z");
  await expect(page.locator(".gs-player")).toContainText("Tiles38");
});

test("Ninefold: a typed number goes into the chosen square, and the arrow keys move the choice", async ({ page }) => {
  await open(page, "ninefold", "Ninefold");
  const empty = (await summary(page)).entities;
  await page.keyboard.press("1");
  await expect.poll(async () => (await summary(page)).vars.moves).toBe(1);
  await page.keyboard.press("Backspace");
  await expect.poll(async () => (await summary(page)).vars.moves).toBe(2);
  expect((await summary(page)).entities, "nine number keys under the eighty-one squares, from the first level on").toBe(empty);
  expect(empty).toBe(90);
});

test("Letter Loom: letters are typed, R included, and Enter judges a full word", async ({ page }) => {
  await open(page, "letter-loom", "Letter Loom");
  for (const letter of "river") await page.keyboard.press(letter);
  await expect.poll(async () => (await summary(page)).vars.typed, "r is a letter here, not Restart").toBe("river");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await summary(page)).vars.row).toBe(1);
  // Only a word is judged: five letters that are none stay typed, and the player is told.
  for (const letter of "qwxzv") await page.keyboard.press(letter);
  await page.keyboard.press("Enter");
  await expect(page.locator(".gs-toast")).toContainText("QWXZV is not a word");
  expect((await summary(page)).vars).toMatchObject({ row: 1, typed: "qwxzv" });
  for (let i = 0; i < 5; i++) await page.keyboard.press("Backspace");
  // The keys on the board can be tapped too: m is the sixth key of the second row.
  await page.mouse.click(...(await cellPoint(page, 5, 8)));
  await expect.poll(async () => (await summary(page)).vars.typed).toBe("m");
});

test("Bramble Patch: a click digs, a right click plants a flag instead", async ({ page }) => {
  await open(page, "bramble-patch", "Bramble Patch");
  await page.mouse.click(...(await cellPoint(page, 3, 3)));
  await expect.poll(async () => (await summary(page)).vars.sown).toBe(1);
  await expect(page.locator(".gs-player")).toContainText("Brambles6");
  await page.mouse.click(...(await cellPoint(page, 0, 0)), { button: "right" });
  await page.mouse.click(...(await cellPoint(page, 6, 6)), { button: "right" });
  // One of the two corners may already be dug; a flag on the other lowers the count.
  await expect.poll(async () => page.locator(".gs-player").innerText()).toMatch(/Brambles\s*[45]/i);
  expect((await summary(page)).vars.burst).toBe(0);
});

test("Ivy Trail: the vine starts with the first key and turns with the next", async ({ page }) => {
  await open(page, "ivy-trail", "Ivy Trail");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await expect.poll(async () => (await summary(page)).vars.dir, { timeout: 5000 }).toBe("down");
  await expect.poll(async () => (await summary(page)).entities, "the vine leaves a trail behind it").toBeGreaterThan(42);
});

test("Ivy Trail: a swipe starts the vine and steers it, as a key does", async ({ page }) => {
  await open(page, "ivy-trail", "Ivy Trail");
  const [x, y] = await cellPoint(page, 6, 6);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 80, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await summary(page)).vars.dir, { timeout: 5000 }).toBe("down");
});

test("Millrace: a click turns a pipe one way, a right click the other", async ({ page }) => {
  await open(page, "millrace", "Millrace");
  await page.mouse.click(...(await cellPoint(page, 1, 1)));
  await expect.poll(async () => (await summary(page)).vars.moves).toBe(1);
  await page.mouse.click(...(await cellPoint(page, 1, 1)), { button: "right" });
  await expect.poll(async () => (await summary(page)).vars.moves).toBe(2);
});

test("Orchard Tumble: a dropped pair lands and the next pair arrives", async ({ page }) => {
  await open(page, "orchard-tumble", "Orchard Tumble");
  expect((await summary(page)).entities).toBe(2);
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Space");
  await expect.poll(async () => (await summary(page)).entities, { timeout: 5000 }).toBe(4);
  await expect(page.getByRole("button", { name: "Turn (X)" })).toBeVisible();
});

test("Pantry Run: the mouse waits for a direction, then runs and gathers crumbs", async ({ page }) => {
  await open(page, "pantry-run", "Pantry Run");
  const before = (await summary(page)).entities;
  await page.keyboard.press("ArrowLeft");
  await expect.poll(async () => (await summary(page)).vars.score, { timeout: 5000 }).toBeGreaterThanOrEqual(20);
  expect((await summary(page)).entities).toBeLessThan(before);
});

test("Backroom Blackjack: a hand is dealt from a fresh deck, played and settled", async ({ page }) => {
  await open(page, "backroom-blackjack", "Backroom Blackjack");
  // Between hands the only button is Deal, and the stakes are a panel beside the board.
  await expect(page.locator(".gs-action:visible")).toHaveText([/^Deal for 10/]);
  await expect(page.locator(".gs-panel-item")).toHaveText(["● 10", "20", "50"]);
  await page.locator(".gs-panel-item", { hasText: "20" }).click();
  await expect(page.locator(".gs-action:visible")).toHaveText([/^Deal for 20/]);
  await page.getByRole("button", { name: /Deal/ }).click();
  await expect.poll(async () => (await summary(page)).entities).toBe(4);
  await expect(page.locator(".gs-panel-item"), "no stakes during a hand").toHaveCount(0);
  // A hand dealt 21 is settled at once; any other is stood on.
  if (((await summary(page)).vars.phase as unknown) === "play") await page.getByRole("button", { name: /Stand/ }).click();
  await expect.poll(async () => (await summary(page)).messages).toBe(1);
  await expect(page.locator(".gs-dialog .gs-text")).toHaveText(/You (win|lose) \d+|A push/);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await summary(page)).vars.phase as unknown).toBe("bet");
  expect([80, 100, 120, 130]).toContain((await summary(page)).vars.chips);
});

test("Backroom Draw Poker: a tapped card is kept, the others are drawn again", async ({ page }) => {
  await open(page, "backroom-poker", "Backroom Draw Poker");
  await page.getByRole("button", { name: /Deal/ }).click();
  await expect.poll(async () => (await summary(page)).entities).toBe(10);
  await expect.poll(async () => (await summary(page)).vars.phase as unknown).toBe("hold");
  // Your five lie on rows 4 to 6, two cells wide each: the middle of the second card.
  await page.mouse.click(...(await cellPoint(page, 2.5, 5)));
  await expect(page.locator(".gs-chip", { hasText: "Hand" })).toBeVisible();
  const before = ((await summary(page)).vars.deck as unknown as number[]).length;
  await page.getByRole("button", { name: /^Draw/ }).click();
  await expect.poll(async () => (await summary(page)).vars.phase as unknown).toBe("bet");
  const after = ((await summary(page)).vars.deck as unknown as number[]).length;
  expect(before - after, "four of yours changed, and whatever the rival drew").toBeGreaterThanOrEqual(4);
  expect(before - after).toBeLessThanOrEqual(9);
  await page.getByRole("button", { name: /Fold/ }).click();
  await expect(page.locator(".gs-dialog .gs-text")).toHaveText(/The pot of 20 comes to me/);
});

test("霧笛の夜: lines are read one by one, a choice changes the picture's scene", async ({ page }) => {
  await open(page, "foghorn-night", "霧笛の夜");
  await expect(page.locator(".gs-dialog .gs-text")).toHaveText(/^灯ヶ崎の灯台/);
  await expect(page.locator(".gs-levels"), "one story: nothing to pick").toBeHidden();
  for (let line = 1; line <= 4; line++) {
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await summary(page)).vars.line).toBe(line);
  }
  await expect(page.locator(".gs-choice")).toHaveText([/灯室へ上がる/, /当直室/]);
  await page.locator(".gs-choice", { hasText: "当直室" }).click();
  await expect.poll(async () => (await summary(page)).vars.scene as unknown).toBe("desk");
  await expect(page.locator(".gs-dialog .gs-text")).toHaveText(/ストーブ/);
  // A line somebody speaks comes with their face.
  await expect(page.locator(".gs-face")).toHaveCount(0);
  for (let read = 0; read < 40 && (await page.locator(".gs-face").count()) === 0; read++) {
    if ((await page.locator(".gs-choice").count()) > 0) await page.locator(".gs-choice").first().click();
    else await page.keyboard.press("Enter");
    await page.waitForTimeout(60);
  }
  await expect(page.locator(".gs-face")).toBeVisible();
  await expect(page.locator(".gs-who")).toHaveText(/源さん|船長/);
});

test("Frost Bowl: a stone is pulled back and let go, slides, stops and is counted; a held button charges a throw", async ({ page }) => {
  await open(page, "frost-bowl", "Frost Bowl");
  // The rink is seen leaning, so a cell is not where a flat board would have it: the page says where the stone is.
  await page.keyboard.press("ArrowLeft");
  const stone = async () => {
    const state = JSON.parse((await page.locator(".gs-player").getAttribute("data-state"))!) as { drops: { x: number; y: number }[] };
    return state.drops[0]!;
  };
  await expect.poll(async () => (await stone()).y).toBeGreaterThan(0);
  const from = await stone();
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, from.y + 40, { steps: 4 });
  await page.mouse.move(from.x, from.y + 90, { steps: 4 });
  await page.mouse.up();
  // It was let go: one stone fewer once it has stopped, and a notice says what it was worth.
  await expect.poll(async () => (await summary(page)).vars.left, { timeout: 15000 }).toBe(3);
  await expect(page.locator(".gs-toast").first()).toHaveText(/\+\d|Out of the house|On the button/);
  // Holding Throw fills the gauge; letting go sends the next stone.
  await expect(page.locator(".gs-action:visible")).toHaveText([/^Throw/]);
  await page.keyboard.down(" ");
  await expect.poll(async () => Number((await summary(page)).vars.power)).toBeGreaterThan(0.3);
  await expect(page.locator(".gs-bar-fill")).toHaveAttribute("style", /width: [1-9]/);
  await page.keyboard.up(" ");
  await expect.poll(async () => (await summary(page)).vars.left, { timeout: 15000 }).toBe(2);
});

test("on a phone the page is the list of games, then one game with a way back", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto("/");
  await expect(page.locator("#games button")).toHaveCount(36);
  await expect(page.locator(".gs-player")).toHaveCount(0);
  await page.locator("#games button", { hasText: "Grove Doubles" }).click();
  await expect(page.locator(".gs-title")).toHaveText("Grove Doubles");
  await expect(page.locator("#games")).toBeHidden();
  await expect(page.locator(".gs-levels"), "one board: nothing to pick").toBeHidden();
  const canvas = (await page.locator(".gs-canvas").boundingBox())!;
  expect(canvas.width, "the board has the width of the screen").toBe(390);
  expect(canvas.height).toBeGreaterThan(380);
  await page.locator(".gs-back").click();
  await expect(page.locator("#games")).toBeVisible();
  await expect(page.locator(".gs-player")).toHaveCount(0);
});

// One test per game: a single test over every level of every game outgrew the time a test is given on CI.
for (const id of [
  "backroom-blackjack",
  "backroom-poker",
  "bramble-patch",
  "dawn-bell",
  "dripstone-chimes",
  "fernwick-glasshouse",
  "foghorn-night",
  "frost-bowl",
  "glassworks",
  "glowroot",
  "grove-doubles",
  "harbour-fresco",
  "hearthfrost",
  "ivory-pairs",
  "ivy-trail",
  "juniper-hop",
  "kiln-hollow",
  "lantern-keeper",
  "larkspur-rally",
  "letter-loom",
  "millrace",
  "mosaic-drop",
  "moth-watch",
  "ninefold",
  "orchard-tumble",
  "pantry-run",
  "pebble-pop",
  "rime-road",
  "rustvault",
  "saltmarsh-patience",
  "scuttle-cove",
  "stoneloft",
  "stormglass-run",
  "thimble-sampler",
  "thistle-drift",
  "yewgate",
]) {
  // Every level of every game: run here before a push, and left out of CI, which confirms with the rest
  // (playwright.config.ts).
  test(`${id}: every level opens from the level picker`, { tag: "@long" }, async ({ page }) => {
    await page.goto(`/#${id}`);
    await page.reload();
    // A game with pictures must load each of its sheets in the built playground; these draw shapes and text only.
    if (
      ![
        "dripstone-chimes",
        "fernwick-glasshouse",
        "hearthfrost",
        "kiln-hollow",
        "letter-loom",
        "ninefold",
        "rime-road",
        "scuttle-cove",
        "stormglass-run",
        "thimble-sampler",
        "yewgate",
      ].includes(id)
    )
      await expect(page.locator(".gs-player"), `${id}: its sprite sheets`).toHaveAttribute("data-state", /"sheets":\["[^\]]+\]/);
    else await expect(page.locator(".gs-player")).toHaveAttribute("data-state", /"level":0/);
    const count = await page.locator(".gs-levels option").count();
    expect(count).toBeGreaterThanOrEqual(1);
    // A game of one board has no picker to show.
    if (count === 1) await expect(page.locator(".gs-levels")).toBeHidden();
    for (let i = 0; i < count && count > 1; i++) {
      await page.locator(".gs-levels").selectOption(String(i));
      await expect(page.locator(".gs-player")).toHaveAttribute("data-state", new RegExp(`"level":${i},`));
      expect((await summary(page)).outcome, `${id} level ${i + 1} must not start already finished`).toBeNull();
    }
  });
}

test("Larkspur Rally: models of solid parts and pictures on the road, seen from behind a car that drives and turns", async ({ page }) => {
  // A slow machine plays slowly, not never: the car is given time to get there, however busy the runner is.
  test.setTimeout(120_000);
  await open(page, "larkspur-rally", "Larkspur Rally");
  const before = await summary(page);
  // Every buggy, tree, bale and post is a model; the road, the fields and the line carry pictures cut from the sheet.
  await expect.poll(async () => (await summary(page)).models ?? 0).toBeGreaterThan(40);
  await expect.poll(async () => (await summary(page)).textures ?? 0).toBeGreaterThan(3);
  await page.keyboard.down("ArrowRight");
  // Nothing moves until the count is over; then the car drives by itself and turns while the key is held.
  await expect.poll(async () => Number((await summary(page)).vars.step), { timeout: 90_000 }).toBeGreaterThan(70);
  await page.keyboard.up("ArrowRight");
  const after = await summary(page);
  expect(after.follow!.x).toBeGreaterThan(before.follow!.x);
  expect(after.follow!.y, "steered right, which on the map is down").toBeGreaterThan(before.follow!.y);
  // Sky, grass, road and the lit faces of cars and trees: far more colours than flat shapes give.
  expect(await coloursDrawn(page)).toBeGreaterThan(12);
});

test("Thistle Drift: the glider turns by an angle, its sparks fly that way, and gloom fades in", async ({ page }) => {
  await open(page, "thistle-drift", "Thistle Drift");
  await expect(page.locator(".gs-bar-fill"), "the light is a gauge").toHaveAttribute("style", /width: 100%/);
  await page.keyboard.down(" ");
  await page.keyboard.down("ArrowRight");
  await expect.poll(async () => Number((await summary(page)).vars.step), { timeout: 10000 }).toBeGreaterThan(20);
  await page.keyboard.up("ArrowRight");
  // Sparks are entities of their own: more on the board than the glider and the gloom it began with.
  await expect.poll(async () => (await summary(page)).entities, { timeout: 10000 }).toBeGreaterThan(5);
  await page.keyboard.up(" ");
  expect((await summary(page)).vars.lives).toBe(3);
  expect(await coloursDrawn(page)).toBeGreaterThan(8);
});
