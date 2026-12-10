// A maker's page (PLAY_MAKE_SHARE_PLAN.md, Phase 2): a work is on it only when its maker put it there; what is one's
// own to see — every work, what is new, what one liked. Run as the site runs it, with SQLite in memory and the
// store of shared games as a Map.
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { handle, type Env, type Store } from "../share/api.ts";
import { HOMEPAGE_MIN_POINTS } from "../share/community.ts";
import { kindOf } from "../share/kind.ts";
import { renderMakerPage } from "../share/maker.ts";
import { game, levels } from "./helpers.ts";
import { database } from "./sqlite.ts";

const NOW = Date.parse("2026-12-10T10:00:00Z");
const SITE = "https://example.test";
let db: ReturnType<typeof database>;
let env: Env;
let kept: Map<string, string>;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  db = database();
  kept = new Map();
  const store: Store = {
    get: async (key) => kept.get(key) ?? null,
    put: async (key, value) => void kept.set(key, value),
    delete: async (key) => void kept.delete(key),
    list: async ({ prefix }) => ({ keys: [...kept.keys()].filter((name) => name.startsWith(prefix ?? "")).map((name) => ({ name })), list_complete: true }),
  };
  env = { SCORES: db, GAMES: store, X_CLIENT_ID: "client-id", ADMIN_TOKEN: "keeper-of-the-site" };
});
afterEach(() => void vi.useRealTimers());

type Answer = { status: number; body: any };
const asked = async (method: string, path: string, headers: Record<string, string>, body?: unknown): Promise<Answer> => {
  const response = await handle(new Request(`${SITE}${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), env);
  return { status: response.status, body: await response.json() };
};
/** Somebody signed in, who has played whatever they like or speak of. */
function person(id: string, handleAtX: string) {
  const at = new Date(NOW).toISOString();
  const token = id.padEnd(40, "t");
  db.raw
    .prepare("INSERT INTO users (id, handle, handle_lower, display_name, avatar_url, created_at, updated_at) VALUES (?, ?, ?, ?, NULL, ?, ?)")
    .run(id, handleAtX, handleAtX.toLowerCase(), `${handleAtX} the maker`, at, at);
  db.raw
    .prepare("INSERT INTO identities (provider, provider_sub, provider_created_at, user_id, created_at) VALUES ('x', ?, '2015-03-01T00:00:00.000Z', ?, ?)")
    .run(`x-${id}`, id, at);
  db.raw
    .prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
    .run(createHash("sha256").update(token).digest("hex"), id, NOW / 1000 + 86_400 * 20, at);
  return (method: string, path: string, body?: unknown, origin: string | null = SITE): Promise<Answer> => {
    const spoken = /^\/api\/games\/([A-Za-z0-9]+)\/(?:like|comments)$/.exec(path);
    if (spoken && method === "POST")
      db.raw.prepare("INSERT OR IGNORE INTO plays (game_id, user_id, ended, created_at) VALUES (?, ?, 1, ?)").run(spoken[1]!, id, at);
    return asked(method, path, { cookie: `__Host-mg_session=${token}`, ...(origin ? { origin } : {}) }, body);
  };
}
const anybody = (method: string, path: string, body?: unknown) => asked(method, path, {}, body);
const bundle = (title?: string, data?: unknown) => {
  const document = JSON.parse(JSON.stringify(game("lantern-keeper"))) as Record<string, unknown>;
  if (title) document.title = title;
  if (data) document.data = data;
  return { game: document, levels: levels(game("lantern-keeper")).slice(0, 1) };
};
const later = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000);
const idsOf = (answer: Answer): string[] => (answer.body.works as { id: string }[]).map((work) => work.id);

describe("a maker's page", () => {
  test("a work just shared is on its maker's page; its maker takes it off and puts it back, and nobody else does", async () => {
    const hazel = person("maker00000000001", "Hazel_x");
    const fan = person("fan0000000000001", "fan");
    const { id } = (await hazel("POST", "/api/games", bundle("Lantern Night"))).body as { id: string };

    // Who it is, and the work — under the handle however its letters are written.
    const listed = [
      {
        id,
        title: "Lantern Night",
        kind: "game",
        path: `/games/Hazel_x/${id}`,
        author: "@Hazel_x",
        likeCount: 0,
        commentCount: 0,
        created: new Date(NOW).toISOString(),
      },
    ];
    expect(await anybody("GET", "/api/makers/hazel_x")).toEqual({
      status: 200,
      body: { handle: "Hazel_x", name: "Hazel_x the maker", x: "https://x.com/Hazel_x", works: listed },
    });
    expect((await anybody("GET", "/api/makers/nobody_here")).status).toBe(404);
    expect((await anybody("GET", "/api/makers/not%20a%20handle")).status).toBe(404);
    // Its page says to its maker alone that it is theirs, and on their page.
    expect((await hazel("GET", `/api/games/${id}/comments`)).body).toMatchObject({ mine: true, shown: true });
    expect((await fan("GET", `/api/games/${id}/comments`)).body).not.toHaveProperty("mine");
    expect((await anybody("GET", `/api/games/${id}/comments`)).body).not.toHaveProperty("shown");

    // Only its maker, signed in, from a page of this site, saying which.
    expect((await anybody("POST", `/api/games/${id}/shown`, { shown: false })).status).toBe(401);
    expect((await fan("POST", `/api/games/${id}/shown`, { shown: false })).status).toBe(403);
    expect((await hazel("POST", `/api/games/${id}/shown`, { shown: false }, null)).status).toBe(403);
    expect(await hazel("POST", `/api/games/${id}/shown`, { shown: "yes" })).toMatchObject({ status: 400, body: { field: "shown" } });
    expect((await hazel("POST", "/api/games/NoSuchGame12/shown", { shown: true })).status).toBe(404);
    expect(idsOf(await anybody("GET", "/api/makers/Hazel_x"))).toEqual([id]);

    // Taken off, and put back.
    expect(await hazel("POST", `/api/games/${id}/shown`, { shown: false })).toEqual({ status: 200, body: { shown: false, page: "/games/Hazel_x" } });
    expect(idsOf(await anybody("GET", "/api/makers/Hazel_x"))).toEqual([]);
    expect((await hazel("GET", `/api/games/${id}/comments`)).body).toMatchObject({ mine: true, shown: false });
    expect(await hazel("POST", `/api/games/${id}/shown`, { shown: true })).toEqual({ status: 200, body: { shown: true, page: "/games/Hazel_x" } });
    expect((await anybody("GET", "/api/makers/Hazel_x")).body.works).toEqual(listed);
    expect((await hazel("GET", `/api/games/${id}/comments`)).body).toMatchObject({ mine: true, shown: true });
    // A like shows there.
    await fan("POST", `/api/games/${id}/like`, { liked: true });
    expect((await anybody("GET", "/api/makers/Hazel_x")).body.works[0]).toMatchObject({ likeCount: 1 });

    expect((await hazel("POST", `/api/games/${id}/shown`, { shown: false })).body).toMatchObject({ shown: false });
    expect(idsOf(await anybody("GET", "/api/makers/Hazel_x"))).toEqual([]);

    // Shown and then taken down, it is gone from the page with its address.
    await hazel("POST", `/api/games/${id}/shown`, { shown: true });
    expect((await hazel("DELETE", `/api/games/${id}`)).status).toBe(200);
    expect(idsOf(await anybody("GET", "/api/makers/Hazel_x"))).toEqual([]);
  });

  test("a work's kind is read from its documents: a story, maps and foes, or neither", async () => {
    expect(kindOf({ data: { story: {} } })).toBe("novel");
    expect(kindOf({ data: { maps: {}, foes: {} } })).toBe("rpg");
    expect(kindOf({ data: { maps: {} } })).toBe("game");
    expect(kindOf(null)).toBe("game");
    const hazel = person("maker00000000001", "hazel");
    const { id } = (await hazel("POST", "/api/games", bundle("A Story", { story: { start: {} } }))).body as { id: string };
    await hazel("POST", `/api/games/${id}/shown`, { shown: true });
    expect((await anybody("GET", "/api/makers/hazel")).body.works[0]).toMatchObject({ id, kind: "novel" });
  });

  test("somebody set aside has no page", async () => {
    const hazel = person("maker00000000001", "hazel");
    const { id } = (await hazel("POST", "/api/games", bundle())).body as { id: string };
    await hazel("POST", `/api/games/${id}/shown`, { shown: true });
    db.raw.prepare("UPDATE users SET blocked = 1 WHERE id = 'maker00000000001'").run();
    expect((await anybody("GET", "/api/makers/hazel")).status).toBe(404);
  });

  test("the shelf of the front page takes no work its maker took off their page", async () => {
    const hazel = person("maker00000000001", "hazel");
    const { id } = (await hazel("POST", "/api/games", bundle())).body as { id: string };
    await hazel("POST", `/api/games/${id}/shown`, { shown: false });
    db.raw.prepare("INSERT INTO site_settings (name, value, updated_at) VALUES ('listByPoints', 'auto', ?)").run(new Date(NOW).toISOString());
    for (let n = 0; n < HOMEPAGE_MIN_POINTS; n++)
      await person(`fan${String(n).padStart(13, "0")}`, `fan_${n}`)("POST", `/api/games/${id}/like`, { liked: true });
    expect((await anybody("GET", "/api/community/games")).body.games).toEqual([]);
    await hazel("POST", `/api/games/${id}/shown`, { shown: true });
    expect((await anybody("GET", "/api/community/games")).body.games).toMatchObject([{ id }]);
  });
});

describe("what is one's own", () => {
  test("every work of one's own, the newest first, shown or not — a work from before there were pages among them", async () => {
    const hazel = person("maker00000000001", "hazel");
    const first = (await hazel("POST", "/api/games", bundle("First"))).body.id as string;
    later(60);
    const second = (await hazel("POST", "/api/games", bundle("Second", { story: {} }))).body.id as string;
    await hazel("POST", `/api/games/${second}/shown`, { shown: false });
    // As a work shared before this was: nothing written of it.
    db.raw.prepare("DELETE FROM game_stats WHERE game_id = ?").run(first);

    expect((await anybody("GET", "/api/me/works")).status).toBe(401);
    const mine = await hazel("GET", "/api/me/works");
    expect(mine.body).toMatchObject({
      handle: "hazel",
      news: { likes: 0, comments: 0 },
      works: [
        { id: second, title: "Second", kind: "novel", shown: false, path: `/games/hazel/${second}` },
        { id: first, title: "First", kind: "game", shown: true, path: `/games/hazel/${first}` },
      ],
    });
    // Somebody else's list is their own.
    expect((await person("fan0000000000001", "fan")("GET", "/api/me/works")).body.works).toEqual([]);
  });

  test("what others liked and said since one last looked is news; one's own is not, and looking ends it", async () => {
    const hazel = person("maker00000000001", "hazel");
    const fan = person("fan0000000000001", "fan");
    const { id } = (await hazel("POST", "/api/games", bundle())).body as { id: string };
    expect((await hazel("GET", "/api/me/news")).body).toEqual({ likes: 0, comments: 0 });
    await fan("POST", `/api/games/${id}/like`, { liked: true });
    await fan("POST", `/api/games/${id}/comments`, { body: "the ending!" });
    await hazel("POST", `/api/games/${id}/comments`, { body: "thank you" });
    expect((await hazel("GET", "/api/me/news")).body).toEqual({ likes: 1, comments: 1 });
    expect((await fan("GET", "/api/me/news")).body).toEqual({ likes: 0, comments: 0 });
    expect((await anybody("GET", "/api/me/news")).status).toBe(401);

    expect((await hazel("POST", "/api/me/news", undefined, null)).status).toBe(403);
    later(1);
    expect((await hazel("POST", "/api/me/news")).body).toEqual({ likes: 0, comments: 0 });
    expect((await hazel("GET", "/api/me/news")).body).toEqual({ likes: 0, comments: 0 });
    later(30);
    await person("fan0000000000002", "fan_two")("POST", `/api/games/${id}/like`, { liked: true });
    expect((await hazel("GET", "/api/me/news")).body).toEqual({ likes: 1, comments: 0 });

    // Seen up to when the page counted: what came between the count and the word that it was seen is still news.
    const counted = (await hazel("GET", "/api/me/works")).body as { at: string; news: unknown };
    expect(counted.news).toEqual({ likes: 1, comments: 0 });
    later(2);
    await person("fan0000000000003", "fan_three")("POST", `/api/games/${id}/like`, { liked: true });
    later(2);
    expect((await hazel("POST", "/api/me/news", { at: counted.at })).body).toEqual({ likes: 1, comments: 0 });
    // A moment yet to come is not taken, and the date never goes back.
    expect((await hazel("POST", "/api/me/news", { at: "2999-01-01T00:00:00.000Z" })).body).toEqual({ likes: 0, comments: 0 });
    await hazel("POST", "/api/me/news", { at: counted.at });
    expect((await hazel("GET", "/api/me/news")).body).toEqual({ likes: 0, comments: 0 });
  });

  test("the works one liked, the last liked first, on a page or not", async () => {
    const hazel = person("maker00000000001", "hazel");
    const fan = person("fan0000000000001", "fan");
    const first = (await hazel("POST", "/api/games", bundle("First"))).body.id as string;
    const second = (await hazel("POST", "/api/games", bundle("Second"))).body.id as string;
    await fan("POST", `/api/games/${first}/like`, { liked: true });
    later(5);
    await fan("POST", `/api/games/${second}/like`, { liked: true });
    expect((await fan("GET", "/api/me/liked")).body.works).toMatchObject([
      { id: second, title: "Second", author: "@hazel", path: `/games/hazel/${second}`, likeCount: 1 },
      { id: first, title: "First" },
    ]);
    // A work liked before kinds and covers were written down is said as it is, and written down then.
    kept.set(`g:${first}`, JSON.stringify({ ...JSON.parse(kept.get(`g:${first}`)!), game: { ...bundle("First").game, data: { story: {} } } }));
    db.raw.prepare("UPDATE game_stats SET kind = NULL WHERE game_id = ?").run(first);
    expect((await fan("GET", "/api/me/liked")).body.works[1]).toMatchObject({ id: first, kind: "novel" });
    expect(db.raw.prepare("SELECT kind FROM game_stats WHERE game_id = ?").get(first)).toEqual({ kind: "novel" });
    await fan("POST", `/api/games/${second}/like`, { liked: false });
    expect(idsOf(await fan("GET", "/api/me/liked"))).toEqual([first]);
    expect(idsOf(await hazel("GET", "/api/me/liked"))).toEqual([]);
  });

  test("a liked work that was shared with a key is among them, and one taken down is not", async () => {
    // Shared as a site without signing in shares (the whole site's works are found at this one too).
    const fan = person("fan0000000000001", "fan");
    const open = { ...env, X_CLIENT_ID: undefined, SHARE_WITHOUT_SIGN_IN: "1" };
    const made = await handle(new Request(`${SITE}/api/games`, { method: "POST", body: JSON.stringify({ ...bundle("By A Key"), name: "Rowan" }) }), open);
    const keyed = (await made.json()) as { id: string; key: string };
    expect(keyed.key).toBeTruthy();
    expect((await fan("POST", `/api/games/${keyed.id}/like`, { liked: true })).body).toMatchObject({ likeCount: 1 });
    expect((await fan("GET", "/api/me/liked")).body.works).toEqual([
      {
        id: keyed.id,
        title: "By A Key",
        kind: "game",
        path: `/p/${keyed.id}`,
        author: "Rowan",
        likeCount: 1,
        commentCount: 0,
        created: new Date(NOW).toISOString(),
      },
    ]);
    expect(
      (await handle(new Request(`${SITE}/api/games/${keyed.id}`, { method: "DELETE", headers: { authorization: `Bearer ${keyed.key}` } }), open)).status,
    ).toBe(200);
    expect(idsOf(await fan("GET", "/api/me/liked"))).toEqual([]);
  });
});

describe("the page at /games/<handle>", () => {
  const page = async () => "<html><head><title>A maker — MulmoGames</title></head><body></body></html>";
  const at = (path: string) => renderMakerPage(new Request(`${SITE}${path}`), { ...env, page }, path.split("?")[0]!.split("/")[2]!);

  test("has the maker's name in its title and on its card; other letters' case is sent on; nobody is a page that says so", async () => {
    person("maker00000000001", "Hazel_x");
    const found = await at("/games/Hazel_x");
    expect(found.status).toBe(200);
    const html = await found.text();
    expect(html).toContain("<title>@Hazel_x — MulmoGames</title>");
    expect(html).toContain('<meta property="og:title" content="@Hazel_x — MulmoGames" />');
    expect(html).toContain(`<meta property="og:url" content="${SITE}/games/Hazel_x" />`);

    const sent = await at("/games/hazel_x?lang=ja");
    expect(sent.status).toBe(302);
    expect(sent.headers.get("location")).toBe("/games/Hazel_x?lang=ja");

    const nobody = await at("/games/nobody_here");
    expect(nobody.status).toBe(404);
    expect(await nobody.text()).toContain("<title>A maker — MulmoGames</title>");
  });
});
