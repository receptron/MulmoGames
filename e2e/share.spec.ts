// Making, sharing and playing a game somebody wrote, in a real browser. The site's service (functions/ on Cloudflare)
// is run here in the test itself, with a Map to keep things in: the pages ask it exactly as they ask the site.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { handle, type Env, type Store } from "../share/api.ts";
import { NOVEL, serve, VIEW } from "../share/mcp.ts";
import { TEMPLATE } from "../share/novel.ts";
import { RPG_TEMPLATE } from "../share/rpg.ts";
import { voiceFile } from "../share/voice.ts";
import { database } from "../tests/sqlite.ts";

function memory(): Store & { kept: Map<string, string> } {
  const kept = new Map<string, string>();
  return {
    kept,
    get: async (key) => kept.get(key) ?? null,
    put: async (key, value) => void kept.set(key, value),
    delete: async (key) => void kept.delete(key),
    list: async ({ prefix }) => ({ keys: [...kept.keys()].filter((name) => name.startsWith(prefix)).map((name) => ({ name })) }),
  };
}

const folder = new URL("../games/lantern-keeper/", import.meta.url);
const bundle = () => ({
  game: JSON.parse(readFileSync(new URL("game.json", folder), "utf8")),
  levels: readdirSync(new URL("levels/", folder))
    .sort()
    .slice(0, 2)
    .map((name) => JSON.parse(readFileSync(new URL(`levels/${name}`, folder), "utf8"))),
});
/** As an assistant answers: words, a fenced block, more words. */
const answered = (doc: unknown) => `Here is your game!\n\n\`\`\`json\n${JSON.stringify(doc, null, 2)}\n\`\`\`\n\nEnjoy.`;

// The view's frame stands at another origin on this machine; a browser asks leave before one local page reads from
// another, and there is nobody here to give it.
test.use({
  launchOptions: { args: ["--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessRespectPreflightResults"] },
});

const TOKEN = "keeper-of-the-site";
let store: ReturnType<typeof memory>;
let problems: string[];
let elsewhere: string[];

// The pages as they were built: read from the build, since the server under test has no clean addresses of its own.
const file = async (path: string) => readFileSync(new URL(`../playground/dist${path}`, import.meta.url), "utf8");
// (The site of these tests has no signing in, and shares for anybody: it says so itself, as share/api.ts asks.)
const mcpEnv = () => ({ GAMES: store, ADMIN_TOKEN: TOKEN, SHARE_WITHOUT_SIGN_IN: "1", guide: () => file("/authoring.md"), view: () => file("/view.html") });

/** The site's service and its clean addresses, answered by the test. */
async function site(page: Page): Promise<void> {
  const env = { GAMES: store, ADMIN_TOKEN: TOKEN, SHARE_WITHOUT_SIGN_IN: "1" };
  const asked = (route: Parameters<Parameters<Page["route"]>[1]>[0]) => {
    const request = route.request();
    const body = request.postData();
    return new Request(request.url(), { method: request.method(), headers: request.headers(), ...(body === null ? {} : { body }) });
  };
  const given = async (route: Parameters<Parameters<Page["route"]>[1]>[0], response: Response) =>
    route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  await page.route(/\/api\//, async (route) => given(route, await handle(asked(route), env)));
  await page.route(/\/mcp$/, async (route) => given(route, await serve(asked(route), mcpEnv())));
  for (const [address, served] of [
    [/\/p\/[A-Za-z0-9]+(\?[^#]*)?$/, "/play.html"],
    [/\/make(\?[^#]*)?$/, "/make.html"],
    [/\/admin$/, "/admin.html"],
  ] as const)
    await page.route(address, async (route) => route.fulfill({ status: 200, contentType: "text/html", body: await file(served) }));
}

test.beforeEach(async ({ page, baseURL }) => {
  store = memory();
  problems = [];
  elsewhere = [];
  page.on("pageerror", (error) => problems.push(`uncaught: ${error.message}`));
  page.on("console", (message) => {
    if (message.text().includes("GL Driver Message")) return;
    if (message.type() === "error" || message.type() === "warning") problems.push(`${message.type()}: ${message.text()}`);
  });
  page.on("request", (request) => {
    if (!request.url().startsWith(baseURL!) && !/^(data|blob|about):/.test(request.url())) elsewhere.push(request.url());
  });
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await site(page);
});

const playing = (page: Page) => page.locator(".gs-player[data-state]");
/** Presses something kept under the bar's "more" button: the list is opened first. */
const more = async (page: Page, what: string) => {
  await page.click("#more > summary");
  await page.click(what);
};

test("a game is asked for, pasted, mended, played, shared, and played again from its address", async ({ page, baseURL }) => {
  await page.goto("/make?lang=en");
  // The request to give an assistant says what is wanted and where the guide is.
  await page.fill("#idea", "a keeper lights lanterns in a cellar");
  await expect(page.locator("#prompt")).toHaveValue(/a keeper lights lanterns in a cellar/);
  await expect(page.locator("#prompt")).toHaveValue(new RegExp(`${baseURL}/authoring\\.md`));
  await page.click("#copy-prompt");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('{ "game": <the game document>');
  await page.click("#copy-whole");
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("# Writing a game");

  // Words that are no game.
  await page.fill("#pasted", "Sorry, I cannot do that.");
  await page.click("#check");
  await expect(page.locator("#problems")).toContainText("no JSON object");

  // A game with a mistake: it is told where, in words to hand back.
  const broken = bundle();
  broken.game.rules[0].do = [{ fly: {} }];
  await page.fill("#pasted", answered(broken));
  await page.click("#check");
  await expect(page.locator("#problems")).toContainText("game: rules.0.do");
  await page.locator("#problems button").click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/Mend them and answer with the whole corrected JSON[\s\S]*- game: rules\.0\.do/);
  await expect(playing(page)).toHaveCount(0);

  // The mended answer, pasted with the assistant's words round it: it plays at once.
  await page.fill("#pasted", answered(bundle()));
  await page.click("#check");
  await expect(page.locator("#verdict")).toContainText("It works");
  await expect(playing(page)).toHaveCount(1);
  await expect(page.locator(".gs-title")).toHaveText("Lantern Keeper");
  expect(store.kept.size, "playing it keeps nothing").toBe(0);

  // Shared under a name: an address, and a key this browser keeps.
  await page.fill("#name", "Hazel");
  await page.click("#share");
  const address = await page.locator("#address").getAttribute("href");
  expect(address).toMatch(new RegExp(`^${baseURL}/p/[A-Za-z0-9]{12}$`));
  await expect(page.locator("#key-link")).toHaveAttribute("href", /\/make#key=[A-Za-z0-9]{32}$/);
  await expect(page.locator("#mine")).toContainText("Lantern Keeper");

  // The address plays it, and says whose it is and that it is a user's.
  await page.goto(`${address}?lang=en`);
  await expect(playing(page)).toHaveCount(1);
  await expect(page.locator("#who")).toHaveText("by Hazel");
  await expect(page.locator("#notice")).toContainText("Made by a user of MulmoGames, not by MulmoGames");
  // The site's name is first on the bar, and leads to its front page.
  await expect(page.locator("#bar > :first-child")).toHaveText("MulmoGames");
  await expect(page.locator("#home")).toHaveAttribute("href", "/");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex");
  await expect(page).toHaveTitle("Lantern Keeper — MulmoGames");
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => JSON.parse((await playing(page).getAttribute("data-state"))!).vars.moves).toBeGreaterThan(0);

  expect(problems, "the pages reported problems").toEqual([]);
  expect(elsewhere, "nothing is asked of any other site").toEqual([]);
});

test("a work is on its maker's page until they take it off; the page is theirs to see whole, with what is new", async ({ page }) => {
  // Two people in the database; the browser is one of them (the cookie put on its requests, as the jar would) or nobody.
  const db = database();
  const at = new Date().toISOString();
  const tokens = { hazel: "h".repeat(40), fan: "f".repeat(40) };
  for (const [id, name, token] of [
    ["user000000000001", "hazel_x", tokens.hazel],
    ["user000000000002", "fan_x", tokens.fan],
  ] as const) {
    db.raw
      .prepare("INSERT INTO users (id, handle, handle_lower, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, name, name, name === "hazel_x" ? "Hazel" : "Fan", at, at);
    db.raw
      .prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
      .run(createHash("sha256").update(token).digest("hex"), id, 4_102_444_800, at);
  }
  const env: Env = { GAMES: store, SCORES: db, X_CLIENT_ID: "client-id" };
  const origin = "https://games.example";
  const as = async (token: string, path: string, body: unknown) =>
    (
      await handle(
        new Request(`${origin}${path}`, { method: "POST", headers: { cookie: `__Host-mg_session=${token}`, origin }, body: JSON.stringify(body) }),
        env,
      )
    ).json() as Promise<{ id: string }>;
  const { id } = await as(tokens.hazel, "/api/games", bundle());
  // Somebody played it and liked it before its maker looked.
  await as(tokens.fan, `/api/games/${id}/played`, { ended: true });
  await as(tokens.fan, `/api/games/${id}/like`, { liked: true });

  let signedIn = true;
  await page.route(/\/api\//, async (route) => {
    const request = route.request();
    const body = request.postData();
    const response = await handle(
      new Request(request.url(), {
        method: request.method(),
        headers: { ...request.headers(), ...(signedIn ? { cookie: `__Host-mg_session=${tokens.hazel}` } : {}) },
        ...(body === null ? {} : { body }),
      }),
      env,
    );
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  await page.route(/^https?:\/\/[^/]+\/games\/[^/]+\/[A-Za-z0-9]+(\?[^#]*)?$/, async (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: await file("/play.html") }),
  );
  await page.route(/^https?:\/\/[^/]+\/games\/[^/?]+(\?[^#]*)?$/, async (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: await file("/maker.html") }),
  );

  // Nobody in particular: who the maker is, and the work — shared, it is on its maker's page.
  signedIn = false;
  await page.goto("/games/hazel_x?lang=en");
  await expect(page).toHaveTitle("@hazel_x — MulmoGames");
  await expect(page.locator("#maker")).toContainText("Hazel");
  await expect(page.locator("#maker a")).toHaveAttribute("href", "https://x.com/hazel_x");
  await expect(page.locator("#works .mk-card")).toHaveCount(1);
  await expect(page.locator("#none")).toHaveCount(0);
  await expect(page.locator("#maker-make")).toHaveAttribute("href", "/make?kind=novel");
  await expect(page.locator("#mine")).toHaveCount(0);

  // The maker: the same address is "My works" — the work is there, on the page, and a like is news.
  signedIn = true;
  await page.goto("/games/hazel_x?lang=en");
  await expect(page.locator("#mine h2")).toHaveText("My works");
  await expect(page.locator("#news")).toHaveText("New since you last looked — likes: 1, comments: 0");
  const mine = page.locator("#my-works .mk-card");
  await expect(mine).toHaveCount(1);
  await expect(mine.locator(".mk-title")).toHaveText("Lantern Keeper");
  await expect(mine.locator(".mk-about")).toHaveText("Game · ♥ 1 · 💬 0");
  await expect(mine.locator(".mk-link")).toHaveAttribute("href", `/games/hazel_x/${id}`);
  await expect(mine.locator(".mk-shown")).toHaveText("On my page");
  // The account's list leads here from any page, and says there is news until it was seen — which it now was.
  await expect(page.locator("#me-works")).toHaveAttribute("href", "/games/hazel_x");

  // On the work's own page its maker — and nobody else — is offered the way to take it off the page, and to put it back.
  await page.goto(`/games/hazel_x/${id}?lang=en`);
  await expect(playing(page)).toHaveCount(1);
  await page.click("#more > summary");
  await expect(page.locator("#show-mine")).toHaveText("Take off my page");
  await page.click("#show-mine");
  await expect(page.locator("#told")).toHaveText("It is off your page. Its address still works.");
  await expect(page.locator("#show-mine")).toHaveText("Show on my page");
  if (!(await page.locator("#show-mine").isVisible())) await page.click("#more > summary");
  await page.click("#show-mine");
  await expect(page.locator("#told")).toHaveText("It is on your page now.");
  await expect(page.locator("#show-mine")).toHaveText("Take off my page");
  await expect(page.locator("#me-news")).toHaveCount(0);

  signedIn = false;
  await page.goto(`/games/hazel_x/${id}?lang=en`);
  await expect(playing(page)).toHaveCount(1);
  await expect(page.locator("#like")).toHaveText("♡ 1");
  await expect(page.locator("#show-mine")).toHaveCount(0);
  // The bar says what the work is and whose, and its maker's name is the way to their other works.
  await expect(page.locator("#work-title")).toHaveText("Lantern Keeper");
  await expect(page.locator("#who")).toHaveText("by @hazel_x");
  await expect(page.locator("#maker-link")).toHaveAttribute("href", "/games/hazel_x");
  await page.goto("/games/hazel_x?lang=en");
  const works = page.locator("#works .mk-card");
  await expect(works).toHaveCount(1);
  await expect(works.locator(".mk-title")).toHaveText("Lantern Keeper");
  await expect(works.locator(".mk-link")).toHaveAttribute("href", `/games/hazel_x/${id}`);
  await expect(works.locator(".mk-shown")).toHaveCount(0);

  // Taken off from My works, it is gone from the page; its address goes on working.
  signedIn = true;
  await page.goto("/games/hazel_x?lang=en");
  await expect(page.locator("#news")).toHaveCount(0);
  await expect(mine.locator(".mk-shown")).toHaveText("On my page");
  await mine.locator(".mk-shown").click();
  await expect(mine.locator(".mk-shown")).toHaveText("Not on my page");
  signedIn = false;
  await page.goto("/games/hazel_x?lang=en");
  await expect(page.locator("#none")).toHaveCount(1);
  await page.goto(`/games/hazel_x/${id}?lang=en`);
  await expect(playing(page)).toHaveCount(1);

  // Shared twice more under the same title, and once under another: the works of one title stand together, the
  // first shared first, each saying which it is.
  const second = (await as(tokens.hazel, "/api/games", bundle())).id;
  const third = (await as(tokens.hazel, "/api/games", bundle())).id;
  const other = bundle();
  other.game.title = "Harbour Lights";
  await as(tokens.hazel, "/api/games", other);
  await page.goto("/games/hazel_x?lang=en");
  // (To anybody: the two of them that are on the page, and the other beside them.)
  await expect(page.locator("#works > .mk-card .mk-title")).toHaveText("Harbour Lights");
  await expect(page.locator("#works > .mk-group .mk-same")).toHaveText("2 works with this title, in the order they were shared");
  await expect(page.locator("#works > .mk-group .mk-card")).toHaveCount(2);
  signedIn = true;
  await page.goto("/games/hazel_x?lang=en");
  const group = page.locator("#my-works > .mk-group");
  await expect(page.locator("#my-works > .mk-card .mk-title")).toHaveText("Harbour Lights");
  await expect(group.locator(".mk-same")).toHaveText("3 works with this title, in the order they were shared");
  const which = async (): Promise<(string | undefined)[]> =>
    group.locator(".mk-card").evaluateAll((cards) => cards.map((card) => (card as HTMLElement).dataset.id));
  expect(await which()).toEqual([id, second, third]);
  await expect(group.locator(".mk-order")).toHaveText([/^1 of 3 · /, /^2 of 3 · /, /^3 of 3 · /]);
  // One of them taken down: the ones left say again which each is, and one left alone is a work like any other.
  page.once("dialog", (dialog) => void dialog.accept());
  await group.locator(`[data-id="${second}"] .mk-own button`).last().click();
  await expect(group.locator(".mk-order")).toHaveText([/^1 of 2 · /, /^2 of 2 · /]);
  await expect(group.locator(".mk-same")).toHaveText("2 works with this title, in the order they were shared");
  page.once("dialog", (dialog) => void dialog.accept());
  await group.locator(`[data-id="${third}"] .mk-own button`).last().click();
  await expect(group.locator(".mk-card")).toHaveCount(1);
  await expect(group.locator(".mk-order")).toHaveText("");
  await expect(group.locator(".mk-same")).toHaveText("");
  signedIn = false;

  expect(problems, "the pages reported problems").toEqual([]);

  // A name nobody has: the site says so (which the browser notes), and so does the page.
  await page.goto("/games/nobody_here?lang=en");
  await expect(page.locator("#nobody")).toHaveText("Nobody here has that name.");
  expect(problems).toEqual(["error: Failed to load resource: the server responded with a status of 404 (Not Found)"]);
  expect(elsewhere, "nothing is asked of any other site").toEqual([]);
});

test("somebody signed in shares with no key, under their handle, at an address of their own", async ({ page, baseURL }) => {
  // Signed in: a user and a term in the database, and the cookie of that term on every request (a page's script
  // never sees it, and here the test stands where the browser's cookie jar would).
  const db = database();
  const token = "s".repeat(40);
  const at = new Date().toISOString();
  db.raw
    .prepare("INSERT INTO users (id, handle, handle_lower, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run("user000000000001", "hazel_x", "hazel_x", "Hazel", at, at);
  db.raw
    .prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
    .run(createHash("sha256").update(token).digest("hex"), "user000000000001", 4_102_444_800, at);
  const env: Env = { GAMES: store, SCORES: db, X_CLIENT_ID: "client-id" };
  let keysSent = 0;
  await page.route(/\/api\//, async (route) => {
    const request = route.request();
    const body = request.postData();
    if (request.headers().authorization) keysSent++;
    const response = await handle(
      new Request(request.url(), {
        method: request.method(),
        headers: { ...request.headers(), cookie: `__Host-mg_session=${token}` },
        ...(body === null ? {} : { body }),
      }),
      env,
    );
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  await page.route(/^https?:\/\/[^/]+\/games\/[^/]+\/[A-Za-z0-9]+(\?[^#]*)?$/, async (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: await file("/play.html") }),
  );

  await page.goto("/make?lang=en");
  await expect(page.locator("#account")).toContainText("Signed in as @hazel_x");
  await expect(page.locator("#account a")).toHaveAttribute("href", "https://x.com/hazel_x");
  await page.fill("#pasted", answered(bundle()));
  await page.click("#check");
  await expect(playing(page)).toHaveCount(1);
  await page.click("#share");
  const address = await page.locator("#address").getAttribute("href");
  expect(address).toMatch(new RegExp(`^${baseURL}/games/hazel_x/[A-Za-z0-9]{12}$`));
  // No key is made, told or kept: the game is theirs by who they are.
  await expect(page.locator("#key-link")).toHaveCount(0);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((name) => name.includes("key")))).toEqual([]);
  expect(keysSent).toBe(0);
  await expect(page.locator("#mine")).toContainText("Lantern Keeper");
  await expect(page.locator("#name")).toHaveValue("@hazel_x");
  await expect(page.locator("#name")).toBeDisabled();

  await page.goto(`${address}?lang=en`);
  await expect(playing(page)).toHaveCount(1);
  await expect(page.locator("#who")).toHaveText("by @hazel_x");

  // A heart and what was said, for anybody signed in. What somebody wrote is shown as the text it is.
  await expect(page.locator("#like")).toHaveText("♡ 0");
  await page.click("#like");
  await expect(page.locator("#like")).toHaveText("♥ 1");
  await expect(page.locator("#like")).toHaveAttribute("aria-pressed", "true");
  await more(page, "#comments");
  await expect(page.locator("#talk")).toContainText("Nobody has said anything yet.");
  // Typed with the keyboard, letter by letter: the letters are the comment's, not the game's (an 'r' does not start
  // the level again, an arrow moves nobody).
  const before = await page.locator(".gs-player").getAttribute("data-state");
  await page.click("#comment");
  await page.keyboard.type("river ");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#comment")).toHaveValue("river ");
  // Nor is a key pressed on one of the dialog's buttons: Enter on Close closes it, and Space is not the game's.
  await page.locator("#talk .sh-row button:not(#post-comment)").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#talk")).not.toHaveAttribute("open", "");
  await more(page, "#comments");
  expect(await page.locator(".gs-player").getAttribute("data-state")).toBe(before);
  await page.fill("#comment", "Lovely <img src=x onerror=alert(1)> lanterns");
  await page.click("#post-comment");
  await expect(page.locator(".sh-comment-body")).toHaveText("Lovely <img src=x onerror=alert(1)> lanterns");
  await expect(page.locator("#talk img")).toHaveCount(0);
  await expect(page.locator(".sh-comment-who")).toHaveAttribute("href", "https://x.com/hazel_x");
  await expect(page.locator("#comments")).toHaveText("Comments 1");
  // Too soon for another: the site's words are shown.
  await page.fill("#comment", "and another");
  await page.click("#post-comment");
  await expect(page.locator("#talk-error")).toContainText("wait a moment");
  // Their own to delete.
  await page.click(".sh-comment button");
  await expect(page.locator(".sh-comment")).toHaveCount(0);
  expect(db.raw.prepare("SELECT COUNT(*) AS n FROM likes").get()).toEqual({ n: 1 });
  expect(db.raw.prepare("SELECT COUNT(*) AS n FROM comments WHERE deleted_at IS NOT NULL").get()).toEqual({ n: 1 });
  // Their own game: nothing is earned by it.
  expect(db.raw.prepare("SELECT COUNT(*) AS n FROM point_ledger").get()).toEqual({ n: 0 });
  await page.click("#talk .sh-row button:not(#post-comment)");

  // Signed out, the page offers the way in, and back to itself afterwards.
  await page.goto("/make?lang=en");
  await page.click("#sign-out");
  await expect(page.locator("#sign-in")).toHaveAttribute("href", "/api/auth/x/start?next=%2Fmake%3Flang%3Den");
  expect(db.raw.prepare("SELECT COUNT(*) AS n FROM sessions").get()).toEqual({ n: 0 });
  // Signed out, a heart pressed asks them in, and back to the game afterwards.
  await page.goto(`${address}?lang=en`);
  await expect(page.locator("#like")).toHaveText("♡ 1");
  // (Nobody is known to have played it here: the heart says what it takes, and asks nothing of the site.)
  await page.click("#like");
  await expect(page.locator("#told")).toHaveText("Play it for a while to like it or comment.");
  // Played a while — counted in the inputs the play took, which the shell says, whatever the game shows of itself —
  // the heart is theirs to press.
  await expect(page.locator("#like")).toHaveAttribute("data-may", "false");
  for (let step = 0; step < 48; step++) await page.keyboard.press(["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown"][step % 4]!);
  await expect.poll(async () => Number(await playing(page).getAttribute("data-inputs"))).toBeGreaterThanOrEqual(30);
  await expect(page.locator("#like")).toHaveAttribute("data-may", "true");
  await expect(page.locator("#like")).not.toHaveClass(/sh-not-yet/);
  await expect(page.locator("#me-sign-in")).toHaveAttribute("href", `/api/auth/x/start?next=${encodeURIComponent(`${new URL(address!).pathname}?lang=en`)}`);
  await page.goto("/make?lang=en");
  // A site with signing in shares for nobody else: a game can be checked and played, and there is nothing to share with.
  await expect(page.locator("#account")).toContainText("Sign in to share");
  await page.fill("#pasted", answered(bundle()));
  await page.click("#check");
  await expect(playing(page)).toHaveCount(1);
  await expect(page.locator("#share")).toBeHidden();
  await expect(page.locator("#name")).toBeHidden();
  // The one answer of "no" this test asks for on purpose (a comment too soon) is the only failure the browser saw.
  const refusals = problems.filter((problem) => /the server responded with a status of (401|429)/.test(problem));
  expect(refusals).toHaveLength(1);
  expect(
    problems.filter((problem) => !refusals.includes(problem)),
    "the pages reported problems",
  ).toEqual([]);
  expect(elsewhere, "nothing is asked of any other site").toEqual([]);
});

test("a shared game is made again from, reported, and taken down by its maker", async ({ page, browser }) => {
  await page.goto("/make?lang=en");
  await page.fill("#pasted", JSON.stringify(bundle()));
  await page.click("#check");
  await page.fill("#name", "Hazel");
  await page.click("#share");
  const address = (await page.locator("#address").getAttribute("href"))!;
  const id = address.split("/").pop()!;

  // Somebody else, in a browser of their own, opens it and makes theirs from it.
  const context = await browser.newContext();
  const other = await context.newPage();
  await site(other);
  await other.goto(`${address}?lang=en`);
  await expect(playing(other)).toHaveCount(1);
  await more(other, "#remix");
  await expect(other).toHaveURL(new RegExp(`/make\\?from=${id}`));
  await expect(other.locator("#prompt")).toHaveValue(/Here is a game written in it:[\s\S]*Lantern Keeper/);
  await other.fill("#idea", "set it by the sea");
  await expect(other.locator("#prompt")).toHaveValue(/Change it like this: set it by the sea/);
  // For an assistant the site is connected to, the request is the work's address and what to change: it opens the
  // work itself. The connector's address is told beside it.
  await expect(other.locator("#connector-prompt")).toHaveValue(new RegExp(`make a new version of this work: \\S+/p/${id}\\nWhat to change: set it by the sea`));
  await expect(other.locator("#connector-address")).toHaveText(/\/mcp\/novel$/);
  // What is copied carries the game itself.
  await other.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await other.click("#copy-prompt");
  expect(await other.evaluate(() => navigator.clipboard.readText())).toMatch(/"title":"Lantern Keeper"[\s\S]*Change it like this: set it by the sea/);
  const theirs = bundle();
  theirs.game.title = "Tide Keeper";
  await other.fill("#pasted", JSON.stringify(theirs));
  await other.click("#check");
  await other.fill("#name", "Hazel");
  await other.click("#share");
  await expect(other.locator("#share-error"), "a name is its first holder's").toContainText("already has that name");
  await other.fill("#name", "Rowan");
  await other.click("#share");
  await other.goto(`${await other.locator("#address").getAttribute("href")}?lang=en`);
  await expect(other.locator("#who")).toHaveText("by Rowan");
  await expect(other.locator("#from")).toHaveText("made from Lantern Keeper (Hazel)");
  await expect(other.locator("#from")).toHaveAttribute("href", `/p/${id}`);

  // They report the first one; the keeper sees it.
  await other.goto(`${address}?lang=en`);
  await more(other, "#report");
  await other.fill("#reason", "It is unkind.");
  await other.click("#send-report");
  await expect(other.locator("dialog")).toContainText("Thank you");
  await other.goto("/admin");
  await other.fill("#token", "not the token");
  await other.click("#load");
  await expect(other.locator("#reports")).toContainText("not allowed");
  await other.fill("#token", TOKEN);
  await other.click("#load");
  await expect(other.locator("#reports")).toContainText("It is unkind.");
  await expect(other.locator("#reports")).toContainText("Lantern Keeper");
  await context.close();

  // The maker takes it down from the list their key shows; its address then says so.
  await page.goto("/make?lang=en");
  page.once("dialog", (dialog) => void dialog.accept());
  await page.locator("#mine li", { hasText: "Lantern Keeper" }).locator("button").click();
  await expect(page.locator("#mine")).not.toContainText("Lantern Keeper");
  await page.goto(`${address}?lang=en`);
  await expect(page.locator("#message")).toContainText("There is no game at this address");
  expect(problems.filter((problem) => !problem.includes("404") && !problem.includes("403") && !problem.includes("409"))).toEqual([]);
});

test("a stranger's game asks nothing of any other site, and its words are only ever words", async ({ page }) => {
  const doc = bundle();
  doc.game.title = '<img src="https://tracker.test/pixel.png" onerror="window.pwned = 1">';
  doc.game.description = "See https://phish.test/login";
  doc.game.assets = { sheets: { art: { src: "https://tracker.test/sheet.png", cell: 64 } } };
  const made = await handle(new Request("https://example.test/api/games", { method: "POST", body: JSON.stringify(doc) }), {
    GAMES: store,
    SHARE_WITHOUT_SIGN_IN: "1",
  });
  const { path, error, problems: told } = (await made.json()) as { path?: string; error?: string; problems?: string[] };
  // Either it is refused as it stands, or it is kept and played without a picture fetched: both are safe. What is not
  // allowed is a request leaving the site or its words becoming a page.
  if (!path) {
    expect(error).toBeTruthy();
    expect(told?.join(" ")).toMatch(/assets|src/);
    return;
  }
  await page.goto(`${path}?lang=en`);
  await expect(playing(page)).toHaveCount(1);
  await expect(page.locator(".gs-title")).toHaveText(doc.game.title);
  expect(await page.evaluate(() => (window as unknown as { pwned?: number }).pwned)).toBeUndefined();
  await expect(page.locator(".gs-player a")).toHaveCount(0);
  expect(elsewhere).toEqual([]);
});

test("a shared game's pictures are drawn by its own script, with nothing fetched for them", async ({ page }) => {
  const doc = bundle();
  // Beside the sheets it has from files, which a shared game is played without.
  doc.game.assets.sheets.art = {
    cell: 128,
    draw: [
      [
        { rect: [0, 0, 100, 100], fill: { from: [0, 0], to: [0, 100], colors: ["#0b1026", "#3d5a80"] } },
        { circle: [50, 50, 30], fill: "#f2d98a" },
        { path: "M30 60 Q50 76 70 60", stroke: "#7a2e2e", width: 4 },
      ],
    ],
  };
  const keeper = Object.keys(doc.game.archetypes)[0]!;
  doc.game.archetypes[keeper].view.sprite = { sheet: "art", frames: 0 };
  const made = await handle(new Request("https://example.test/api/games", { method: "POST", body: JSON.stringify(doc) }), {
    GAMES: store,
    SHARE_WITHOUT_SIGN_IN: "1",
  });
  const { path, problems: told } = (await made.json()) as { path?: string; problems?: string[] };
  expect(told ?? []).toEqual([]);
  await page.goto(`${path}?lang=en`);
  await expect(playing(page)).toHaveCount(1);
  await expect.poll(async () => JSON.parse((await playing(page).getAttribute("data-state"))!).sheets).toEqual(["art"]);
  expect(elsewhere).toEqual([]);
});

test("a story's words are written out as they are read: a key shows the rest of them, and the next one reads on", async ({ page }) => {
  const doc = JSON.parse(JSON.stringify({ game: TEMPLATE.game, levels: TEMPLATE.levels }));
  // Slowly, so that the key is pressed while they are being written however slow the machine is.
  doc.game.theme.letters = 5;
  // (Its pictures are references to uploads that are not there: they are drawn by the script here.)
  const cell = (fill: string) => [{ rect: [0, 0, 100, 100], fill }];
  doc.game.assets.sheets = {
    harbor: { cell: 128, draw: [cell("#1b2a3a")] },
    lamp: { cell: 128, draw: [cell("#3a2a1b")] },
    mira: { cell: 128, draw: [cell("#c9a27a"), cell("#a27ac9"), cell("#7ac9a2"), cell("#c97a7a")] },
    tam: { cell: 128, draw: [cell("#7a8fc9"), cell("#c9c27a"), cell("#7ac9c2"), cell("#9a7ac9")] },
  };
  const made = await handle(new Request("https://example.test/api/games", { method: "POST", body: JSON.stringify(doc) }), {
    GAMES: store,
    SHARE_WITHOUT_SIGN_IN: "1",
  });
  const { path, problems: told } = (await made.json()) as { path?: string; problems?: string[] };
  expect(told ?? []).toEqual([]);
  await page.goto(`${path}?lang=en`);
  const vars = async () => JSON.parse((await playing(page).getAttribute("data-state"))!).vars as { scene: string; line: number };
  await page.getByRole("button", { name: "Begin" }).click();
  await expect.poll(vars).toMatchObject({ scene: "start", line: 0 });
  // Being written: all its words are in the page, the rest of them unseen, and there is nothing yet to read on to.
  await expect(playing(page)).toHaveAttribute("data-writing", "1");
  await expect(page.locator(".gs-text")).toHaveText("The last ferry left an hour ago.");
  await expect(page.locator(".gs-unwritten")).not.toBeEmpty();
  await expect(page.locator(".gs-more")).toBeHidden();
  await page.keyboard.press("Enter");
  await expect(playing(page)).not.toHaveAttribute("data-writing", "1");
  await expect(page.locator(".gs-unwritten")).toBeEmpty();
  await expect(page.locator(".gs-more")).toBeVisible();
  expect(await vars()).toMatchObject({ scene: "start", line: 0 });
  await page.keyboard.press("Enter");
  await expect.poll(vars).toMatchObject({ scene: "start", line: 1 });
  await expect(page.locator(".gs-text")).toHaveText("Then who lit the lamp on the pier?");
});

test("a story reads on by itself when asked to: line after line, as far as the next question", async ({ page }) => {
  const doc = JSON.parse(JSON.stringify({ game: TEMPLATE.game, levels: TEMPLATE.levels }));
  const cell = (fill: string) => [{ rect: [0, 0, 100, 100], fill }];
  doc.game.assets.sheets = {
    harbor: { cell: 128, draw: [cell("#1b2a3a")] },
    lamp: { cell: 128, draw: [cell("#3a2a1b")] },
    mira: { cell: 128, draw: [cell("#c9a27a"), cell("#a27ac9"), cell("#7ac9a2"), cell("#c97a7a")] },
    tam: { cell: 128, draw: [cell("#7a8fc9"), cell("#c9c27a"), cell("#7ac9c2"), cell("#9a7ac9")] },
  };
  const made = await handle(new Request("https://example.test/api/games", { method: "POST", body: JSON.stringify(doc) }), {
    GAMES: store,
    SHARE_WITHOUT_SIGN_IN: "1",
  });
  const { path } = (await made.json()) as { path: string };
  await page.goto(`${path}?lang=en`);
  const vars = async () => JSON.parse((await playing(page).getAttribute("data-state"))!).vars as { scene: string; line: number };
  // The voice is off, and the page has no button for it (it is offered only by an address that asks: `?voice`).
  // Each line is given the time it takes to read.
  await expect(page.locator(".gs-voice")).toHaveCount(0);
  await expect(playing(page)).toHaveAttribute("data-voice", "off");
  // Off until asked for; and a question is the reader's to answer.
  await expect(playing(page)).toHaveAttribute("data-auto", "false");
  await page.getByRole("button", { name: "Begin" }).click();
  await expect.poll(vars).toMatchObject({ scene: "start", line: 0 });
  await page.locator(".gs-auto").click();
  await expect(playing(page)).toHaveAttribute("data-auto", "true");
  await expect(page.locator(".gs-auto")).toHaveAttribute("aria-pressed", "true");
  // No key is pressed: both lines are read on from, and the story waits at what it asks.
  await expect.poll(vars, { timeout: 30_000 }).toMatchObject({ scene: "start", line: 2 });
  await expect(page.getByRole("button", { name: "Walk out to the lamp" })).toBeVisible();
  // Asked for once, it is on in the next story too — and turned off, the line shown stays.
  await page.getByRole("button", { name: "Walk out to the lamp" }).click();
  await expect.poll(vars).toMatchObject({ scene: "pier", line: 0 });
  await page.locator(".gs-auto").click();
  await expect(playing(page)).toHaveAttribute("data-auto", "false");
  expect(await page.evaluate(() => localStorage.getItem("mulmogamescript:auto"))).toBe("0");
});

test("the role-playing game the RPG maker gives to be copied is played in the page: talk with a face, a fight on a map of its own", async ({ page }) => {
  // (A whole fight read letter by letter: longer than the usual test on a loaded machine.)
  test.setTimeout(120_000);
  const doc = JSON.parse(JSON.stringify(RPG_TEMPLATE));
  const cell = (fill: string) => [{ rect: [0, 0, 100, 100], fill }];
  // (Something is met within a few steps: how long the moor stays quiet is not what is tested.)
  doc.game.data.lands.moor.danger = 60;
  doc.game.assets.sheets.faces = { cell: 128, draw: ["#7b5ea7", "#b9812e", "#4f9a8a", "#3b1d3f"].map(cell) };
  doc.game.assets.sheets.foes = { cell: 256, draw: ["#6a8f3a", "#3a6f8f", "#8f6a3a", "#5a2a6a"].map(cell) };
  // (The pictures are generated ones, which a test has none of: drawn here, a cell for each of theirs.)
  doc.game.assets.sheets.hero = { cell: 96, draw: Array.from({ length: 16 }, () => cell("#2f5fd0")) };
  doc.game.assets.sheets.folk = { cell: 96, draw: ["#7b5ea7", "#b9812e", "#c0564a", "#4f9a8a"].map(cell) };
  const made = await handle(new Request("https://example.test/api/games", { method: "POST", body: JSON.stringify(doc) }), {
    GAMES: store,
    SHARE_WITHOUT_SIGN_IN: "1",
  });
  const { path } = (await made.json()) as { path: string };
  await page.goto(`${path}?lang=en`);
  const told = async () => JSON.parse((await playing(page).getAttribute("data-state"))!) as { map: string; messages: number; vars: Record<string, unknown> };
  const read = async () => {
    // (A message is written out letter by letter: a key then shows the rest, and the next reads on.)
    for (let i = 0; i < 40 && (await told()).messages > 0 && (await page.locator(".gs-choice").count()) === 0; i++) {
      await page.keyboard.press("Enter");
      await page.waitForTimeout(60);
    }
  };
  await expect.poll(async () => (await told()).vars.here).toBe("village");
  // To the one who gives the quest: her words beside her face, and the key.
  for (const key of ["ArrowLeft", "ArrowLeft", "ArrowUp", "ArrowUp", "ArrowLeft"]) await page.keyboard.press(key);
  await expect(page.locator(".gs-who")).toHaveText("Odda");
  await expect(page.locator(".gs-face")).toBeVisible();
  await read();
  await expect.poll(async () => (await told()).vars.items).toEqual(["herb", "key"]);
  // Out of the village and onto the moor, until something is met: the fight is on a map of its own.
  for (const key of ["ArrowDown", "ArrowDown", "ArrowRight", "ArrowRight", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown"]) await page.keyboard.press(key);
  await expect.poll(async () => (await told()).map).toBe("moor");
  for (const key of ["ArrowDown", "ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight"]) await page.keyboard.press(key);
  for (let step = 0; step < 300 && (await told()).vars.fighting !== 1; step++) await page.keyboard.press(step % 2 === 0 ? "ArrowRight" : "ArrowLeft");
  expect(await told()).toMatchObject({ map: "arena", vars: { fighting: 1 } });
  await read();
  await expect(page.getByRole("button", { name: "Fight" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Herb (1)" })).toBeVisible();
  // Fought to its end, one way or the other, the play is back on a map of the world.
  for (let turn = 0; turn < 60 && (await told()).vars.fighting === 1; turn++) {
    await read();
    // (A choice just taken is still in the page for a moment, and gone before it can be pressed again: that is no failure.)
    const fight = page.getByRole("button", { name: "Fight" });
    if (await fight.count()) await fight.click({ timeout: 2000 }).catch(() => undefined);
  }
  await read();
  expect(["moor", "village"]).toContain((await told()).map);
  expect((await told()).vars.fighting).toBe(0);
});

test("a site with no signing in shares nothing: the make page says so, and still checks and plays a game", async ({ page }) => {
  // The same pages over a service that was not told to share for anybody (the site of the other tests was).
  const closed: Env = { GAMES: store };
  await page.route(/\/api\//, async (route) => {
    const request = route.request();
    const body = request.postData();
    const response = await handle(
      new Request(request.url(), { method: request.method(), headers: request.headers(), ...(body === null ? {} : { body }) }),
      closed,
    );
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  await page.goto("/make?lang=en");
  await expect(page.locator("#account")).toContainText("Sharing is not open on this site yet");
  await expect(page.locator("#sign-in")).toHaveCount(0);
  await page.fill("#pasted", answered(bundle()));
  await page.click("#check");
  await expect(playing(page)).toHaveCount(1);
  await expect(page.locator("#share")).toBeHidden();
  // Asked all the same, the service keeps nothing.
  const refused = await handle(new Request("https://example.test/api/games", { method: "POST", body: JSON.stringify(bundle()) }), closed);
  expect(refused.status).toBe(403);
  expect(await store.list({ prefix: "g:" })).toEqual({ keys: [] });
});

/** The policy a host makes of what a view declares, as the specification writes it out. */
const policyOf = (csp: { resourceDomains: string[]; connectDomains: string[]; frameDomains?: string[] }): string => {
  const res = csp.resourceDomains.join(" ");
  return [
    "default-src 'none'",
    `script-src 'self' 'unsafe-inline' ${res}`,
    `style-src 'self' 'unsafe-inline' ${res}`,
    `connect-src 'self' ${csp.connectDomains.join(" ")}`,
    `img-src 'self' data: ${res}`,
    `font-src 'self' ${res}`,
    `media-src 'self' data: ${res}`,
    `frame-src ${csp.frameDomains?.join(" ") || "'none'"}`,
    "object-src 'none'",
    "base-uri 'self'",
  ].join("; ");
};

/** The host's half: the view in a frame, told what the tool was asked and what it answered; what the view says is kept in `seen`. */
const hosted = (page: Page, args: unknown, result: unknown, at: string, late = 0): Promise<void> =>
  page.evaluate(
    ({ args, result, at, late }) => {
      const seen = ((window as any).seen = [] as any[]);
      const frame = document.createElement("iframe");
      frame.id = "view";
      frame.setAttribute("sandbox", "allow-scripts allow-same-origin");
      frame.style.cssText = "width:700px;height:600px;border:0";
      window.addEventListener("message", (event) => {
        if (event.source !== frame.contentWindow) return;
        const message = event.data;
        seen.push(message);
        const send = (body: object) => frame.contentWindow!.postMessage({ jsonrpc: "2.0", ...body }, "*");
        if (message.method === "ui/initialize")
          send({
            id: message.id,
            result: {
              protocolVersion: message.params.protocolVersion,
              hostInfo: { name: "test-host", version: "1" },
              hostCapabilities: { openLinks: {} },
              hostContext: {
                theme: "dark",
                displayMode: "inline",
                availableDisplayModes: ["inline", "fullscreen"],
                containerDimensions: { width: 700, maxHeight: 600 },
              },
            },
          });
        else if (message.method === "ui/notifications/initialized") {
          send({ method: "ui/notifications/tool-input", params: { arguments: args } });
          // (A host may take its time over the answer.)
          setTimeout(() => send({ method: "ui/notifications/tool-result", params: result }), late);
        } else if (message.id !== undefined && message.method) send({ id: message.id, result: {} });
      });
      frame.src = at;
      document.body.replaceChildren(frame);
    },
    { args, result, at, late },
  );

test("inside an assistant's conversation: the MCP server's view is handed a game and plays it", async ({ page, baseURL }) => {
  // The host's half of MCP Apps, as the specification has it: the view in a frame of another origin, under the
  // content security policy made from what the resource declares, spoken to in JSON-RPC over postMessage.
  const rpc = async (method: string, params: unknown) => {
    const response = await serve(new Request(`${baseURL}/mcp`, { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }), mcpEnv());
    return ((await response.json()) as { result: any }).result;
  };
  await page.goto("/admin");
  const listed = await rpc("tools/list", {});
  const tool = listed.tools.find((t: any) => t.name === "share_game");
  expect(tool._meta.ui.resourceUri).toBe(VIEW);
  const resource = (await rpc("resources/read", { uri: VIEW })).contents[0];
  expect(resource.mimeType).toBe("text/html;profile=mcp-app");
  expect(resource._meta.ui.csp.resourceDomains).toEqual([baseURL]);
  const policy = policyOf(resource._meta.ui.csp);
  // Another origin, as a host gives a view — though on this machine too, since a page from elsewhere may not ask it.
  const elsewhereOrigin = baseURL!.replace("localhost", "127.0.0.1");
  await page.route(`${elsewhereOrigin}/__view`, (route) =>
    route.fulfill({ status: 200, contentType: "text/html", headers: { "content-security-policy": policy }, body: resource.text }),
  );

  const args = { ...bundle(), name: "Hazel" };
  const result = await rpc("tools/call", { name: "share_game", arguments: args });
  expect(result.isError).toBeUndefined();
  expect(result.content[0].text).toMatch(/is shared at http.*\/p\/[A-Za-z0-9]{12}/);
  expect(JSON.stringify(result.structuredContent), "the model is not handed the documents again").not.toContain("rules");

  await hosted(page, args, result, `${elsewhereOrigin}/__view`);

  const view = page.frameLocator("#view");
  await expect(view.locator(".gs-player[data-state]")).toHaveCount(1);
  await expect(view.locator(".gs-title")).toHaveText("Lantern Keeper");
  await expect(view.locator("#who")).toHaveText("by Hazel");
  // It says what it is, and shows the data it is made of.
  await expect(view.locator("#made")).toHaveText("MulmoGames");
  await view.locator("#source").click();
  await expect(view.locator("#data pre")).toContainText('"mulmogamescript/0"');
  await view.locator("#source").click();
  await expect(view.locator("#data")).toHaveCount(0);
  // It is played there: a key pressed in the frame moves the keeper.
  await view.locator(".gs-canvas").click();
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => JSON.parse((await view.locator(".gs-player").getAttribute("data-state"))!).vars.moves).toBeGreaterThan(0);
  // It tells the host how large it is, and asks the host to open the game's address.
  await view.locator("#open").click();
  const seen = () => page.evaluate(() => (window as any).seen as any[]);
  await expect.poll(async () => (await seen()).find((m) => m.method === "ui/open-link")?.params.url).toBe(result.structuredContent.address);
  expect((await seen()).some((m) => m.method === "ui/notifications/size-changed")).toBe(true);
  expect(problems, "the view reported problems under the host's policy").toEqual([]);
});

test("inside an assistant's conversation a game with attached pictures waits for their addresses, however the host hands them over", async ({
  page,
  baseURL,
}) => {
  const rpc = async (method: string, params: unknown) => {
    const response = await serve(new Request(`${baseURL}/mcp`, { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }), mcpEnv());
    return ((await response.json()) as { result: any }).result;
  };
  const resource = (await rpc("resources/read", { uri: "ui://mulmogames/play.html" })).contents[0];
  const elsewhereOrigin = baseURL!.replace("localhost", "127.0.0.1");
  await page.route(`${elsewhereOrigin}/__view`, (route) =>
    route.fulfill({ status: 200, contentType: "text/html", headers: { "content-security-policy": policyOf(resource._meta.ui.csp) }, body: resource.text }),
  );
  // A game one of whose sheets is an attached picture, and where that picture is: a file of the site's own here.
  const picture = readdirSync(new URL("../playground/dist/assets/", import.meta.url)).find((name) => name.endsWith(".png"))!;
  const args = bundle();
  const sheet = Object.keys(args.game.assets.sheets)[0]!;
  args.game.assets.sheets[sheet] = { src: "asset:Attached1234", cell: 64 };
  const assets = { "asset:Attached1234": `${baseURL}/assets/${picture}` };
  const words = { content: [{ type: "text", text: "shown" }] };
  const sheets = async () => JSON.parse((await page.frameLocator("#view").locator(".gs-player").getAttribute("data-state"))!).sheets as string[];
  const begun = () => page.frameLocator("#view").locator(".gs-player[data-state]");

  // The whole answer, late: nothing is played from the arguments alone meanwhile, and then it has its picture.
  await page.goto("/admin");
  await hosted(
    page,
    args,
    { ...words, structuredContent: { title: "x", shared: false }, _meta: { play: { ...args, assets } } },
    `${elsewhereOrigin}/__view`,
    1500,
  );
  await expect(page.frameLocator("#view").locator("#message")).toBeVisible();
  await expect(begun()).toHaveCount(1);
  await expect.poll(sheets).toContain(sheet);

  // Only the part the model sees too (no `_meta`): the addresses are in it, and go with the game that was asked for.
  await page.goto("/admin");
  await hosted(page, args, { ...words, structuredContent: { title: "x", shared: false, assets } }, `${elsewhereOrigin}/__view`);
  await expect(begun()).toHaveCount(1);
  await expect.poll(sheets).toContain(sheet);

  // A tool that refused the game: what was asked for is not played as if it had been shown.
  await page.goto("/admin");
  await hosted(page, args, { content: [{ type: "text", text: "The game was not shown" }], isError: true }, `${elsewhereOrigin}/__view`);
  await expect(page.frameLocator("#view").locator("#message")).toBeVisible();
  await page.waitForTimeout(600);
  await expect(begun()).toHaveCount(0);
});

test("inside an assistant's conversation a story's voice is made in a frame of the site's own, from the model the site hands on", async ({ page, baseURL }) => {
  // Under the specification's policy a view may start no thread from another origin's file and run no synthesizer:
  // the one frame it declared is the site's page that does, and that page asks the site alone for the model.
  const rpc = async (method: string, params: unknown) => {
    const response = await serve(
      new Request(`${baseURL}/mcp/novel`, { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }),
      mcpEnv(),
      NOVEL,
    );
    return ((await response.json()) as { result: any }).result;
  };
  const resource = (await rpc("resources/read", { uri: VIEW })).contents[0];
  expect(resource._meta.ui.csp.frameDomains).toEqual([baseURL]);
  expect(resource._meta["openai/widgetCSP"].frame_domains).toEqual([baseURL]);
  const elsewhereOrigin = baseURL!.replace("localhost", "127.0.0.1");
  // (The voice is offered only by an address that asks for it: the view is stood up at one that does.)
  await page.route(`${elsewhereOrigin}/__view?voice`, (route) =>
    route.fulfill({ status: 200, contentType: "text/html", headers: { "content-security-policy": policyOf(resource._meta.ui.csp) }, body: resource.text }),
  );
  await page.route(`${baseURL}/voice`, async (route) => route.fulfill({ status: 200, contentType: "text/html", body: await file("/voice.html") }));
  // The model is not fetched in a test: what is handed on here is not one, and the story is played without a voice.
  const parts: string[] = [];
  await page.route(/\/api\/voice\//, async (route) => {
    const response = await voiceFile(new Request(route.request().url()), async () => new Response(new Uint8Array([0, 1, 2, 3])));
    parts.push(`${new URL(route.request().frame().url()).pathname} ${new URL(route.request().url()).pathname}`);
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) });
  });
  await page.goto("/admin");
  const args = JSON.parse(JSON.stringify({ game: TEMPLATE.game, levels: TEMPLATE.levels }));
  const result = await rpc("tools/call", { name: "play_game", arguments: args });
  expect(result.isError).toBeUndefined();
  await hosted(page, args, result, `${elsewhereOrigin}/__view?voice`);

  const view = page.frameLocator("#view");
  const player = view.locator(".gs-player[data-state]");
  await expect(player).toHaveCount(1);
  const line = () => view.locator(".gs-text").first().textContent();
  // The voice is begun as the story is shown: the view's own thread is refused, and the site's page in a frame asks the site.
  await view.locator(".gs-canvas").click();
  await page.keyboard.press("Enter");
  await expect(player).toHaveAttribute("data-voice-via", "frame");
  await expect.poll(() => parts).toContain("/voice /api/voice/models/enc_w16.onnx");
  expect(elsewhere.filter((address) => !address.startsWith(elsewhereOrigin))).toEqual([]);
  // What it was handed is no model: the story has no voice this time, says so, and is read on all the same.
  await expect(player).toHaveAttribute("data-voice", "failed");
  // (Its words are written out letter by letter, and a key meanwhile would only show the rest of them.)
  await expect(player).not.toHaveAttribute("data-writing", "1");
  const before = await line();
  await page.keyboard.press("Enter");
  await expect.poll(line).not.toBe(before);
});

test("a keeper signed in chooses the works of the lists; the front page leads to them, and they lead to making one's own", async ({ page }) => {
  // A maker with a story shown on their page, a keeper (the account X numbers 9001), and somebody who liked the story.
  const db = database();
  const at = new Date().toISOString();
  const tokens = { hazel: "h".repeat(40), keeper: "k".repeat(40), fan: "f".repeat(40) };
  for (const [id, name, token, sub] of [
    ["user000000000001", "hazel_x", tokens.hazel, "5001"],
    ["user000000000002", "keeper_x", tokens.keeper, "9001"],
    ["user000000000003", "fan_x", tokens.fan, "5003"],
  ] as const) {
    db.raw
      .prepare("INSERT INTO users (id, handle, handle_lower, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, name, name, name, at, at);
    db.raw
      .prepare("INSERT INTO identities (provider, provider_sub, provider_created_at, user_id, created_at) VALUES ('x', ?, '2015-01-01T00:00:00.000Z', ?, ?)")
      .run(sub, id, at);
    db.raw
      .prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
      .run(createHash("sha256").update(token).digest("hex"), id, 4_102_444_800, at);
  }
  const env: Env = { GAMES: store, SCORES: db, X_CLIENT_ID: "client-id", ADMIN_X_IDS: "9001" };
  const origin = "https://games.example";
  const as = async (token: string, path: string, body: unknown) =>
    (
      await handle(
        new Request(`${origin}${path}`, { method: "POST", headers: { cookie: `__Host-mg_session=${token}`, origin }, body: JSON.stringify(body) }),
        env,
      )
    ).json() as Promise<{ id: string }>;
  // (A story: what makes a work a sound novel is that it has one.)
  const story = bundle();
  story.game.title = "A Night Read";
  story.game.data = { ...(story.game.data ?? {}), story: { start: { text: "Once." } } };
  const { id } = await as(tokens.hazel, "/api/games", story);
  await as(tokens.hazel, `/api/games/${id}/shown`, { shown: true });
  await as(tokens.fan, `/api/games/${id}/played`, { ended: true });
  await as(tokens.fan, `/api/games/${id}/like`, { liked: true });

  let who: string | null = null;
  await page.route(/\/api\//, async (route) => {
    const request = route.request();
    const body = request.postData();
    const response = await handle(
      new Request(request.url(), {
        method: request.method(),
        headers: { ...request.headers(), ...(who ? { cookie: `__Host-mg_session=${who}` } : {}) },
        ...(body === null ? {} : { body }),
      }),
      env,
    );
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  for (const [address, served] of [
    [/^https?:\/\/[^/]+\/admin(\?[^#]*)?$/, "/admin.html"],
    [/^https?:\/\/[^/]+\/(novels|rpgs)(\?[^#]*)?$/, "/list.html"],
  ] as const)
    await page.route(address, async (route) => route.fulfill({ status: 200, contentType: "text/html", body: await file(served) }));

  // Nobody signed in is shown the way in; somebody who is no keeper is told so, and the number that would make them one.
  await page.goto("/admin");
  await expect(page.locator("#keeper-sign-in")).toBeVisible();
  await expect(page.locator("#keeper")).toBeHidden();
  await expect(page.locator("#token")).toHaveCount(0);
  who = tokens.hazel;
  await page.goto("/admin");
  await expect(page.locator("#not-keeper")).toHaveText("@hazel_x is not a keeper of this site.");
  await expect(page.locator("#x-id")).toContainText("5001");
  await expect(page.locator("#keeper")).toBeHidden();
  await expect(page.locator("#me-keeper")).toHaveCount(0);

  // A keeper sees everything at once, with no token: the works makers show, and what listing by points is set to.
  who = tokens.keeper;
  await page.goto("/admin");
  await expect(page.locator("#me-keeper")).toHaveAttribute("href", "/admin");
  const work = page.locator("#works li");
  await expect(work).toHaveCount(1);
  await expect(work).toContainText("A Night Read by @hazel_x · Sound novel · 1 points · ♥ 1");
  await expect(work).not.toContainText("on the lists");
  await expect(page.locator("#by-points")).toHaveValue("off");
  await expect(page.locator("#min-points")).toHaveValue("10");
  await expect(page.locator("#would")).toHaveText("Turned on at 10 points, no work would be listed by its points.");
  // Which works a number would let in is said before anything is saved.
  await page.fill("#min-points", "1");
  await expect(page.locator("#would")).toHaveText('Turned on at 1 points, these would be listed by their points: "A Night Read".');
  await expect(page.locator("#counts li").first()).toContainText("Last 7 days: opened 0");
  await expect(page.locator("#queue")).toContainText("Nothing is waiting.");
  // Picked, it is on the lists.
  await work.getByRole("button", { name: "Pick", exact: true }).click();
  await expect(work).toContainText("picked · on the lists");
  await expect(work.getByRole("button", { name: "Unpick" })).toBeVisible();

  // The front page has the doors; the list has the pick, and the way to make one's own.
  who = null;
  await page.goto("/?lang=en");
  await expect(page.locator("#to-rpgs")).toHaveAttribute("href", "/rpgs");
  await page.click("#to-novels");
  await expect(page).toHaveTitle("Sound Novels — MulmoGames");
  const picks = page.locator("#picks .mk-card");
  await expect(picks).toHaveCount(1);
  await expect(picks.locator(".mk-title")).toHaveText("A Night Read");
  await expect(picks.locator(".mk-about")).toHaveText("Sound novel · @hazel_x · ♥ 1 · 💬 0");
  await expect(picks.locator(".mk-link")).toHaveAttribute("href", `/games/hazel_x/${id}`);
  await expect(page.locator("#list-make")).toHaveAttribute("href", "/make?kind=novel");
  await expect(page.locator("#liked")).toHaveCount(0);
  // Whoever liked it finds it among what they liked.
  who = tokens.fan;
  await page.reload();
  await expect(page.locator("#liked .mk-card")).toHaveCount(1);
  // No role-playing game was chosen: the list says so, and still leads to making one.
  await page.click("#other-list");
  await expect(page).toHaveTitle("RPGs — MulmoGames");
  await expect(page.locator("#none")).toHaveText("Nothing has been chosen yet. Yours could be the first.");
  await expect(page.locator("#list-make")).toHaveAttribute("href", "/make?kind=rpg");

  // Unpicked, it is on no list again.
  who = tokens.keeper;
  await page.goto("/admin");
  await work.getByRole("button", { name: "Unpick" }).click();
  await expect(work).not.toContainText("picked");
  who = null;
  await page.goto("/novels?lang=en");
  await expect(page.locator("#none")).toBeVisible();
  expect(problems, "the pages reported problems").toEqual([]);
  expect(elsewhere, "nothing is asked of any other site").toEqual([]);
});

test("a game enough people liked is on the front page's shelf, and the keeper keeps one off it", async ({ page }) => {
  // A maker signed in shares a game; ten others like it (written as the service keeps them).
  const db = database();
  const at = new Date().toISOString();
  const person = (id: string, name: string) => {
    db.raw
      .prepare("INSERT INTO users (id, handle, handle_lower, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, name, name, name, at, at);
    db.raw
      .prepare("INSERT INTO identities (provider, provider_sub, provider_created_at, user_id, created_at) VALUES ('x', ?, '2015-01-01T00:00:00.000Z', ?, ?)")
      .run(`x-${id}`, id, at);
    const token = id.padEnd(40, "t");
    db.raw
      .prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
      .run(createHash("sha256").update(token).digest("hex"), id, 4_102_444_800, at);
    return (path: string, body: unknown) =>
      handle(
        new Request(`http://site.test${path}`, {
          method: "POST",
          headers: { cookie: `__Host-mg_session=${token}`, origin: "http://site.test" },
          body: JSON.stringify(body),
        }),
        env,
      );
  };
  const env: Env = { GAMES: store, SCORES: db, X_CLIENT_ID: "client-id", ADMIN_TOKEN: TOKEN };
  // (The keepers of this site let a work on the shelf by its points: off until they say so.)
  db.raw.prepare("INSERT INTO site_settings (name, value, updated_at) VALUES ('listByPoints', 'auto', ?)").run(at);
  const maker = person("maker00000000001", "hazel_x");
  const { id } = (await (await maker("/api/games", bundle())).json()) as { id: string };
  // (Saying so again changes nothing: a work is on its maker's page from the start.)
  await maker(`/api/games/${id}/shown`, { shown: true });
  for (let n = 0; n < 10; n++) {
    // (Each played it, as its page would have said, and then liked it.)
    const fan = person(`fan${String(n).padStart(13, "0")}`, `fan_${n}`);
    await fan(`/api/games/${id}/played`, { ended: true });
    await fan(`/api/games/${id}/like`, { liked: true });
  }

  await page.route(/\/api\//, async (route) => {
    const request = route.request();
    const body = request.postData();
    const response = await handle(
      new Request(request.url(), { method: request.method(), headers: request.headers(), ...(body === null ? {} : { body }) }),
      env,
    );
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  await page.route(/^https?:\/\/[^/]+\/games\/[^/]+\/[A-Za-z0-9]+(\?[^#]*)?$/, async (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: await file("/play.html") }),
  );
  await page.goto("/");
  const shelved = page.locator("#community a");
  await expect(shelved).toHaveCount(1);
  await expect(shelved).toHaveText("Lantern Keeperby @hazel_x · ♥ 10");
  await expect(shelved).toHaveAttribute("href", `/games/hazel_x/${id}`);
  // It is played on its own page, where it says whose it is.
  await shelved.click();
  await expect(playing(page)).toHaveCount(1);
  await expect(page.locator("#like")).toHaveText("♡ 10");

  // Somebody signed in reports it, with a reason chosen and a few words; and reports a comment on it.
  const fan = "fan0000000000000".padEnd(40, "t");
  const talker = person("talker0000000001", "talker");
  await talker(`/api/games/${id}/played`, { ended: true });
  await talker(`/api/games/${id}/comments`, { body: "something unkind" });
  await page.route(/\/api\//, async (route) => {
    const request = route.request();
    const body = request.postData();
    const response = await handle(
      new Request(request.url(), {
        method: request.method(),
        headers: { ...request.headers(), cookie: `__Host-mg_session=${fan}` },
        ...(body === null ? {} : { body }),
      }),
      env,
    );
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  await page.reload();
  await more(page, "#report");
  await page.selectOption("#report-reason", "copyright");
  await page.fill("#report-detail", "the same as another game");
  await page.click("#send-report");
  await expect(page.locator("#report-dialog")).toContainText("Thank you");
  await expect(page.locator("#report-dialog")).toHaveCount(0);
  await more(page, "#comments");
  await page.click(".sh-comment button");
  await page.selectOption("#report-reason", "harassment");
  await page.click("#send-report");
  await expect(page.locator("#report-dialog")).toContainText("Thank you");
  expect(db.raw.prepare("SELECT target_type, reason, detail FROM reports ORDER BY rowid").all()).toEqual([
    { target_type: "game", reason: "copyright", detail: "the same as another game" },
    { target_type: "comment", reason: "harassment", detail: null },
  ]);

  // The keeper — somebody signed in whose number at X the site was told — sees both, what was said of each, and
  // deals with them: the comment deleted, its writer set aside.
  person("keeper0000000001", "keeper_x");
  db.raw.prepare("UPDATE identities SET provider_sub = '9001' WHERE user_id = 'keeper0000000001'").run();
  env.ADMIN_X_IDS = "9001";
  const keeper = "keeper0000000001".padEnd(40, "t");
  await page.route(/\/api\//, async (route) => {
    const request = route.request();
    const body = request.postData();
    const response = await handle(
      new Request(request.url(), {
        method: request.method(),
        headers: { ...request.headers(), cookie: `__Host-mg_session=${keeper}` },
        ...(body === null ? {} : { body }),
      }),
      env,
    );
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  await page.goto("/admin");
  await expect(page.locator("#queue li")).toHaveCount(2);
  const comment = page.locator("#queue li", { hasText: "A comment" });
  await expect(comment).toContainText("something unkind");
  await expect(comment).toContainText("harassment — @fan_0");
  await comment.getByRole("button", { name: "Delete the comment" }).click();
  await expect(page.locator("#queue li")).toHaveCount(1);
  await expect(page.locator("#queue li")).toContainText("copyright: the same as another game");
  page.once("dialog", (dialog) => void dialog.accept());
  await page.locator("#queue li").getByRole("button", { name: "Set them aside" }).click();
  await expect(page.locator("#queue li")).toContainText("(set aside)");
  await page.locator("#queue li").getByRole("button", { name: "Let them back" }).click();
  await page.locator("#queue li").getByRole("button", { name: "Dismiss" }).click();
  await expect(page.locator("#queue")).toContainText("Nothing is waiting.");
  expect(db.raw.prepare("SELECT status, COUNT(*) AS n FROM reports GROUP BY status ORDER BY status").all()).toEqual([
    { status: "actioned", n: 1 },
    { status: "dismissed", n: 1 },
  ]);

  // The keeper keeps it off the shelf: the front page has no shelf at all, and the game's address still works.
  await page.goto("/admin");
  await expect(page.locator("#works li")).toContainText("Lantern Keeper by @hazel_x · Game · 10 points · ♥ 10 · on the lists");
  await page.click('#works button[data-does="hide"]');
  await expect(page.locator("#works li")).toContainText("kept off");
  await page.goto("/");
  await expect(page.locator("#games button").first()).toBeVisible();
  await expect(page.locator("#community")).toBeHidden();
  expect(problems, "the pages reported problems").toEqual([]);
});

test("one play is heard at a time: a play that is touched silences the other pages of the site that were playing", async ({ page, context }) => {
  // (An assistant's conversation holds a view for every version of a work it showed: each went on with its music.)
  const doc = JSON.parse(JSON.stringify({ game: TEMPLATE.game, levels: TEMPLATE.levels }));
  const cell = (fill: string) => [{ rect: [0, 0, 100, 100], fill }];
  doc.game.assets.sheets = {
    harbor: { cell: 128, draw: [cell("#1b2a3a")] },
    lamp: { cell: 128, draw: [cell("#3a2a1b")] },
    mira: { cell: 128, draw: [cell("#c9a27a"), cell("#a27ac9"), cell("#7ac9a2"), cell("#c97a7a")] },
    tam: { cell: 128, draw: [cell("#7a8fc9"), cell("#c9c27a"), cell("#7ac9c2"), cell("#9a7ac9")] },
  };
  const made = await handle(new Request("https://example.test/api/games", { method: "POST", body: JSON.stringify(doc) }), {
    GAMES: store,
    SHARE_WITHOUT_SIGN_IN: "1",
  });
  const { path } = (await made.json()) as { path: string };
  test.setTimeout(120_000);
  // What loops is music: how many tunes a page is sounding, counted where the page hands them to the sound card.
  await context.addInitScript(() => {
    const kept = window as unknown as { looping: Set<AudioBufferSourceNode> };
    kept.looping = new Set();
    const start = AudioBufferSourceNode.prototype.start;
    const stop = AudioBufferSourceNode.prototype.stop;
    AudioBufferSourceNode.prototype.start = function (...given: [number?, number?, number?]) {
      if (this.loop) kept.looping.add(this);
      return start.apply(this, given);
    };
    AudioBufferSourceNode.prototype.stop = function (...given: [number?]) {
      kept.looping.delete(this);
      return stop.apply(this, given);
    };
  });
  const other = await context.newPage();
  await site(other);
  const tunes = (of: typeof page) => of.evaluate(() => (window as unknown as { looping: Set<unknown> }).looping.size);
  for (const one of [page, other]) await one.goto(`${path}?lang=en`);
  await page.getByRole("button", { name: "Begin" }).click();
  await expect.poll(() => tunes(page), { timeout: 30_000 }).toBe(1);
  // The other is begun: it has the music now, and the first has none and says why.
  await other.getByRole("button", { name: "Begin" }).click();
  await expect.poll(() => tunes(other), { timeout: 30_000 }).toBe(1);
  await expect.poll(() => tunes(page)).toBe(0);
  await expect(playing(page)).toHaveAttribute("data-hushed", "1");
  await expect(playing(other)).not.toHaveAttribute("data-hushed", "1");
  // Read on in the first again, it is heard again and the other falls silent: the play itself was where it had been left.
  await page.keyboard.press("Enter");
  await expect.poll(() => tunes(page), { timeout: 30_000 }).toBe(1);
  await expect.poll(() => tunes(other)).toBe(0);
  await expect(playing(other)).toHaveAttribute("data-hushed", "1");
});

test("a novel read to its end asks for a like, a word on X and a work of one's own — and signing in does not lose the end", async ({ page }) => {
  const db = database();
  const at = new Date().toISOString();
  const signedInAs = (id: string, handleAtX: string, token: string) => {
    db.raw
      .prepare("INSERT INTO users (id, handle, handle_lower, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(id, handleAtX, handleAtX.toLowerCase(), handleAtX, at, at);
    db.raw
      .prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
      .run(createHash("sha256").update(token).digest("hex"), id, 4_102_444_800, at);
  };
  signedInAs("maker00000000001", "mira_x", "m".repeat(40));
  signedInAs("reader0000000001", "reed_x", "r".repeat(40));
  const env: Env = { GAMES: store, SCORES: db, X_CLIENT_ID: "client-id" };

  // A novel of one line, on a pale page with pale words (as an assistant wrote one): its maker shares it signed in.
  const doc = JSON.parse(JSON.stringify({ game: TEMPLATE.game, levels: TEMPLATE.levels }));
  doc.game.data.story.title.choices[0].to = "home";
  doc.game.theme = { ...doc.game.theme, background: "#f4e8db", text: "#fff4e7" };
  const cell = (fill: string) => [{ rect: [0, 0, 100, 100], fill }];
  doc.game.assets.sheets = {
    harbor: { cell: 128, draw: [cell("#1b2a3a")] },
    lamp: { cell: 128, draw: [cell("#3a2a1b")] },
    mira: { cell: 128, draw: [cell("#c9a27a"), cell("#a27ac9"), cell("#7ac9a2"), cell("#c97a7a")] },
    tam: { cell: 128, draw: [cell("#7a8fc9"), cell("#c9c27a"), cell("#7ac9c2"), cell("#9a7ac9")] },
  };
  const made = await handle(
    new Request("https://example.test/api/games", {
      method: "POST",
      headers: { cookie: `__Host-mg_session=${"m".repeat(40)}`, origin: "https://example.test" },
      body: JSON.stringify(doc),
    }),
    env,
  );
  const { id, path } = (await made.json()) as { id: string; path: string };
  expect(path).toBe(`/games/mira_x/${id}`);

  // The reader: nobody at first, then signed in — by the way in, which here stands for X and comes straight back.
  let reader = false;
  await page.route(/\/api\//, async (route) => {
    const request = route.request();
    const body = request.postData();
    const asked = new URL(request.url());
    if (asked.pathname === "/api/auth/x/start") {
      reader = true;
      // (A page that goes straight on, as X sends somebody back.)
      return route.fulfill({
        status: 200,
        contentType: "text/html",
        body: `<script>location.replace(${JSON.stringify(asked.searchParams.get("next") ?? "/")})</script>`,
      });
    }
    const response = await handle(
      new Request(request.url(), {
        method: request.method(),
        headers: { ...request.headers(), ...(reader ? { cookie: `__Host-mg_session=${"r".repeat(40)}` } : {}) },
        ...(body === null ? {} : { body }),
      }),
      env,
    );
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  await page.route(/^https?:\/\/[^/]+\/games\/[^/]+\/[A-Za-z0-9]+(\?[^#]*)?$/, async (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: await file("/play.html") }),
  );
  const counts = () => db.raw.prepare("SELECT what, n FROM path_counts ORDER BY what").all();

  // On a telephone: the bar is two rows — the site's name at the left and the way in at the right, and under them
  // the work's title and its maker.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${path}?lang=en`);
  await expect(playing(page)).toHaveCount(1);
  await expect(page.locator("#home")).toHaveText("MulmoGames");
  await expect(page.locator("#who")).toHaveText("by @mira_x");
  await expect(page.locator("#me-sign-in")).toHaveText("Sign in");
  expect((await page.locator("#bar").boundingBox())!.height).toBeLessThan(90);
  const rows = await page.evaluate(() =>
    ["#home", "#about"].map((one) => document.querySelector(one)!.getBoundingClientRect()).map((box) => [box.top, box.bottom]),
  );
  expect(rows[1]![0], "the title stands under the site's name").toBeGreaterThanOrEqual(rows[0]![1]!);
  const edges = await page.evaluate(() =>
    ["#home", "#me-sign-in"].map((one) => document.querySelector(one)!.getBoundingClientRect()).map((box) => [box.left, box.right]),
  );
  expect(edges[0]![0]).toBeLessThan(40);
  expect(edges[1]![1]).toBeGreaterThan(350);
  // The shell's own words can be read on the pale page: its ink is dark there, whatever the game's is.
  await expect(playing(page)).toHaveAttribute("data-ground", "light");
  await expect(page.locator(".gs-title")).toHaveCSS("color", "rgb(31, 35, 53)");

  // Not read yet: the heart is dimmed and says why; nothing asks for anything; making one's own is in the menu.
  await expect(page.locator("#end")).toBeHidden();
  await expect(page.locator("#like")).toHaveText("♡ 0");
  await expect(page.locator("#like")).toHaveClass(/sh-not-yet/);
  await page.click("#like");
  await expect(page.locator("#told")).toHaveText("Read it to the end to like it or comment.");
  await page.click("#more > summary");
  await expect(page.locator("#make-own")).toHaveText("Make your own with ChatGPT");
  await expect(page.locator("#make-own")).toHaveAttribute("href", "/make?kind=novel");
  await expect(page.locator("#remix")).toBeVisible();
  await expect(page.locator("#notice")).toContainText("Made by a user of MulmoGames");
  await page.keyboard.press("Escape");
  await expect(page.locator("#make-own")).toBeHidden();
  await more(page, "#comments");
  await expect(page.locator("#comment")).toBeDisabled();
  await expect(page.locator("#comment")).toHaveAttribute("placeholder", "Read it to the end to like it or comment.");
  await page.click("#talk .sh-row button:not(#post-comment)");

  // Read to its end: the card is under the work, with the three things.
  await page.getByRole("button", { name: "Begin" }).click();
  await expect(playing(page)).not.toHaveAttribute("data-writing", "1");
  await page.keyboard.press("Enter");
  await expect(page.locator("#end")).toBeVisible();
  await expect(page.locator("#end-like")).toHaveText("♡ Like 0");
  await expect(page.locator("#end-make")).toHaveAttribute("href", "/make?kind=novel");
  const share = new URL((await page.locator("#end-share").getAttribute("href"))!);
  expect(share.origin + share.pathname).toBe("https://x.com/intent/post");
  expect(share.searchParams.get("text")).toBe("The Lamp on the Pier — by @mira_x #MulmoGames");
  expect(share.searchParams.get("url")).toBe(`${new URL(page.url()).origin}${path}`);
  expect((await page.locator("#end-like").boundingBox())!.height).toBeGreaterThanOrEqual(52);
  // The card is under the work: the work's last words are still to be seen above it.
  const card = (await page.locator("#end").boundingBox())!;
  const work = (await page.locator("#stage").boundingBox())!;
  expect(work.y + work.height).toBeLessThanOrEqual(card.y + 1);
  await expect(page.locator(".gs-player")).toContainText("Ending 2: The Dark Pier");
  expect(counts()).toEqual([
    { what: "end", n: 1 },
    { what: "open", n: 1 },
  ]);

  // The like, pressed by nobody signed in: off to sign in, and back at the end with the like in — the site told of
  // the play this browser saw.
  await page.click("#end-like");
  await expect(page.locator("#me > summary")).toHaveText("@reed_x");
  await expect(page.locator("#end")).toBeVisible();
  await expect(page.locator("#end-like")).toHaveText("♥ Like 1");
  await expect(page.locator("#end-like")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#end-note")).toHaveText("Your like is in. Thank you for reading to the end.");
  await expect(page.locator("#like")).toHaveText("♥ 1");
  expect(db.raw.prepare("SELECT user_id, ended FROM plays").all()).toEqual([{ user_id: "reader0000000001", ended: 1 }]);
  expect(db.raw.prepare("SELECT user_id FROM likes").all()).toEqual([{ user_id: "reader0000000001" }]);
  expect(await page.evaluate(() => localStorage.getItem("mulmogames.meant"))).toBeNull();
  // What was meant is done once: the page opened again does not like it again, and has no card until the end.
  await page.click("#end-like");
  await expect(page.locator("#end-like")).toHaveText("♡ Like 0");
  await page.reload();
  await expect(page.locator("#like")).toHaveText("♡ 0");
  await expect(page.locator("#like")).not.toHaveClass(/sh-not-yet/);
  await expect(page.locator("#end")).toBeHidden();
  // Somebody who read it says something.
  await more(page, "#comments");
  await page.fill("#comment", "The lamp stays with me.");
  await page.click("#post-comment");
  await expect(page.locator(".sh-comment-body")).toHaveText("The lamp stays with me.");
  await page.click("#talk .sh-row button:not(#post-comment)");
  // Their own menu: making one's own, and the way out.
  await page.click("#me > summary");
  await expect(page.locator("#me-make")).toHaveAttribute("href", "/make?kind=novel");
  await expect(page.locator("#me-sign-out")).toBeVisible();

  // Making one's own: where the card and the menus lead. Three steps with ChatGPT — the address of the maker for
  // this kind of work, where it is added, and words to begin with — and the way by hand folded under them.
  await page.click("#me-make");
  await expect(page.locator("h1")).toContainText("Make a sound novel with ChatGPT");
  await expect(page.locator("#start-address")).toHaveText(`${new URL(page.url()).origin}/mcp/novel`);
  await page.click("#copy-address");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${new URL(page.url()).origin}/mcp/novel`);
  await expect(page.locator(".sh-step")).toHaveCount(3);
  await expect(page.locator("#start-ask")).toHaveValue(/^With MulmoGames, make a sound novel:/);
  await page.click("#copy-ask");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^With MulmoGames, make a sound novel:/);
  await expect(page.locator("#open-chatgpt")).toHaveAttribute("href", "https://chatgpt.com/");
  await expect(page.locator("#kind-novel")).toHaveAttribute("aria-current", "page");
  await expect(page.locator("#by-hand")).not.toHaveAttribute("open", "");
  await expect(page.locator("#pasted")).toBeHidden();
  await page.click("#by-hand > summary");
  await expect(page.locator("#pasted")).toBeVisible();
  await page.click("#kind-rpg");
  await expect(page.locator("h1")).toContainText("Make a role-playing game with ChatGPT");
  await expect(page.locator("#start-address")).toHaveText(`${new URL(page.url()).origin}/mcp/rpg`);
  // A phone 390 wide holds it without scrolling sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  expect(problems, "the pages reported problems").toEqual([]);
});
