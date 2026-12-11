// The keepers and the site's lists (PLAY_MAKE_SHARE_PLAN.md, Phase 3): who a keeper is, what they pick and set, and
// what is on a list because of it. Run as the site runs it, with SQLite in memory and the store of games as a Map.
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { handle, type Env, type Shared, type Store } from "../share/api.ts";
import { stand } from "../share/maker.ts";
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
  // The keepers are the accounts X numbers 9001 and 9002; no token is set, as on the site people come to.
  env = { SCORES: db, GAMES: store, X_CLIENT_ID: "client-id", ADMIN_X_IDS: "9001, 9002,not-a-number" };
});
afterEach(() => void vi.useRealTimers());

type Answer = { status: number; body: any };
const asked = async (method: string, path: string, headers: Record<string, string>, body?: unknown, with_: Env = env): Promise<Answer> => {
  const response = await handle(new Request(`${SITE}${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), with_);
  return { status: response.status, body: await response.json() };
};
/** Somebody signed in, whose account at X has the number `sub`; they have played whatever they like. */
let people = 0;
function person(id: string, handleAtX: string, sub = String(100_000 + ++people)) {
  const at = new Date(NOW).toISOString();
  const token = id.padEnd(40, "t");
  db.raw
    .prepare("INSERT INTO users (id, handle, handle_lower, display_name, avatar_url, created_at, updated_at) VALUES (?, ?, ?, ?, NULL, ?, ?)")
    .run(id, handleAtX, handleAtX.toLowerCase(), handleAtX, at, at);
  db.raw
    .prepare("INSERT INTO identities (provider, provider_sub, provider_created_at, user_id, created_at) VALUES ('x', ?, '2015-03-01T00:00:00.000Z', ?, ?)")
    .run(sub, id, at);
  db.raw
    .prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
    .run(createHash("sha256").update(token).digest("hex"), id, NOW / 1000 + 86_400 * 20, at);
  return (method: string, path: string, body?: unknown, more: Record<string, string> = method === "GET" ? {} : { origin: SITE }): Promise<Answer> => {
    const spoken = /^\/api\/games\/([A-Za-z0-9]+)\/(?:like|comments)$/.exec(path);
    if (spoken && method === "POST")
      db.raw.prepare("INSERT OR IGNORE INTO plays (game_id, user_id, ended, created_at) VALUES (?, ?, 1, ?)").run(spoken[1]!, id, at);
    return asked(method, path, { cookie: `__Host-mg_session=${token}`, ...more }, body);
  };
}
const anybody = (method: string, path: string, body?: unknown) => asked(method, path, {}, body);
const bundle = (title: string, data?: unknown) => {
  const document = JSON.parse(JSON.stringify(game("lantern-keeper"))) as Record<string, unknown>;
  document.title = title;
  if (data) document.data = data;
  return { game: document, levels: levels(game("lantern-keeper")).slice(0, 1) };
};
const NOVEL = { story: { start: { text: "Once." } } };
const idsOf = (answer: Answer): string[] => ((answer.body.works ?? answer.body.games) as { id: string }[]).map((work) => work.id);
/** A work shared and put on its maker's page. */
async function shown(maker: ReturnType<typeof person>, title: string, data?: unknown): Promise<string> {
  const { id } = (await maker("POST", "/api/games", bundle(title, data))).body as { id: string };
  expect((await maker("POST", `/api/games/${id}/shown`, { shown: true })).status).toBe(200);
  return id;
}
const likes = async (id: string, many: number, from = 0): Promise<void> => {
  for (let n = from; n < from + many; n++)
    await person(`f${id.slice(0, 4)}${String(n).padStart(11, "0")}`, `fan_${id.slice(0, 4)}_${n}`)("POST", `/api/games/${id}/like`, { liked: true });
};

describe("who a keeper is", () => {
  test("somebody signed in whose number at X the server was told, asking from this site's page — and nobody else", async () => {
    const keeper = person("keeper0000000001", "keeper", "9001");
    const other = person("other00000000001", "other", "90010");
    expect((await anybody("GET", "/api/admin/works")).status).toBe(403);
    expect((await other("GET", "/api/admin/works")).status).toBe(403);
    expect((await keeper("GET", "/api/admin/works")).status).toBe(200);
    // A question a browser marks as its own page's is one; as another site's, not.
    expect((await keeper("GET", "/api/admin/works", undefined, { "sec-fetch-site": "same-origin" })).status).toBe(200);
    expect((await keeper("GET", "/api/admin/works", undefined, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    // A change says where it comes from.
    expect((await keeper("POST", "/api/admin/settings", { minPoints: 5 }, {})).status).toBe(403);
    expect((await keeper("POST", "/api/admin/settings", { minPoints: 5 }, { origin: "https://elsewhere.test" })).status).toBe(403);
    expect((await keeper("POST", "/api/admin/settings", { minPoints: 5 })).status).toBe(200);
    // Nothing a request is handed in with makes a keeper.
    expect((await asked("GET", "/api/admin/works", {}, undefined, { ...env, keeper: true })).status).toBe(403);
    // A keeper set aside is none; a site told of no keeper has none.
    db.raw.prepare("UPDATE users SET blocked = 1 WHERE id = 'keeper0000000001'").run();
    expect((await keeper("GET", "/api/admin/works")).status).toBe(403);
    db.raw.prepare("UPDATE users SET blocked = 0 WHERE id = 'keeper0000000001'").run();
    env = { ...env, ADMIN_X_IDS: "" };
    expect((await keeper("GET", "/api/admin/works")).status).toBe(403);
  });

  test("a keeper is told they are one, and anybody signed in the number that would make them one", async () => {
    const keeper = person("keeper0000000001", "keeper", "9002");
    const other = person("other00000000001", "other", "4242");
    expect((await keeper("GET", "/api/auth/me")).body).toMatchObject({ user: { handle: "keeper" }, keeper: true });
    expect((await other("GET", "/api/auth/me")).body).not.toHaveProperty("keeper");
    expect((await anybody("GET", "/api/auth/me")).body).toEqual({ user: null });
    expect(await keeper("GET", "/api/auth/keeper")).toEqual({ status: 200, body: { keeper: true, xId: "9002" } });
    expect(await other("GET", "/api/auth/keeper")).toEqual({ status: 200, body: { keeper: false, xId: "4242" } });
    expect((await anybody("GET", "/api/auth/keeper")).status).toBe(401);
  });

  test("a keeper does what the keeper's token did: takes a work down, deletes a comment, sees the reports", async () => {
    const keeper = person("keeper0000000001", "keeper", "9001");
    const hazel = person("maker00000000001", "hazel");
    const fan = person("fan0000000000001", "fan");
    const id = await shown(hazel, "Lantern Night");
    const comment = (await fan("POST", `/api/games/${id}/comments`, { body: "something unkind" })).body.id as string;
    expect((await keeper("GET", `/api/games/${id}/comments`)).body.comments[0]).toMatchObject({ canDelete: true });
    expect((await keeper("DELETE", `/api/games/${id}/comments/${comment}`)).status).toBe(200);
    expect((await keeper("GET", "/api/admin/reports")).status).toBe(200);
    expect((await fan("DELETE", `/api/games/${id}`)).status).toBe(403);
    expect((await keeper("DELETE", `/api/games/${id}`)).status).toBe(200);
    expect((await anybody("GET", `/api/games/${id}`)).status).toBe(404);
  });
});

describe("a work updated by its maker", () => {
  test("keeps its address, likes and comments with new documents; nobody else updates it", async () => {
    const hazel = person("maker00000000001", "hazel");
    const fan = person("fan0000000000001", "fan");
    const id = await shown(hazel, "A Night Read", NOVEL);
    await fan("POST", `/api/games/${id}/like`, { liked: true });
    await fan("POST", `/api/games/${id}/comments`, { body: "lovely" });
    vi.setSystemTime(NOW + 3_600_000);
    const later = new Date(NOW + 3_600_000).toISOString();

    expect((await anybody("POST", "/api/games", { ...bundle("Mine now", NOVEL), update: id })).status).toBe(401);
    expect(await fan("POST", "/api/games", { ...bundle("Mine now", NOVEL), update: id })).toMatchObject({ status: 403, body: { field: "update" } });
    expect(await hazel("POST", "/api/games", { ...bundle("A Night Read", NOVEL), update: "NoSuchGame12" })).toMatchObject({ status: 404 });
    // A work that does not load replaces nothing.
    expect((await hazel("POST", "/api/games", { game: { title: "broken" }, levels: [{}], update: id })).status).toBe(422);
    expect((await anybody("GET", `/api/games/${id}`)).body).toMatchObject({ title: "A Night Read" });

    const updated = await hazel("POST", "/api/games", { ...bundle("A Night Read, mended", { story: { start: { text: "Twice." } } }), update: id });
    expect(updated).toEqual({
      status: 200,
      body: { id, path: `/games/hazel/${id}`, title: "A Night Read, mended", author: "@hazel", updated: true, unlisted: false },
    });
    const now = (await anybody("GET", `/api/games/${id}`)).body;
    expect(now).toMatchObject({ id, title: "A Night Read, mended", created: new Date(NOW).toISOString(), updated: later });
    expect(now.game.data.story.start.text).toBe("Twice.");
    // One work, as before, with what people gave it.
    const mine = (await hazel("GET", "/api/me/works")).body.works;
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ id, title: "A Night Read, mended", likeCount: 1, commentCount: 1, created: new Date(NOW).toISOString(), updated: later });
    expect((await anybody("GET", "/api/makers/hazel")).body.works[0]).toMatchObject({ id, updated: later });
  });

  test("what is written down of a work follows its documents: not older ones read late, nor ones that could not be kept", async () => {
    const hazel = person("maker00000000001", "hazel");
    const id = await shown(hazel, "A Night Read", NOVEL);
    const before = JSON.parse(kept.get(`g:${id}`)!) as Shared;
    const row = () => db.raw.prepare("SELECT title, kind, updated_at FROM game_stats WHERE game_id = ?").get(id);
    vi.setSystemTime(NOW + 3_600_000);
    const later = new Date(NOW + 3_600_000).toISOString();

    // The documents cannot be kept: nothing is replaced, and nothing says it was.
    const put = env.GAMES!.put;
    env.GAMES!.put = async (key, value, options) => (key.startsWith("g:") ? Promise.reject(new Error("no room")) : put(key, value, options));
    expect((await hazel("POST", "/api/games", { ...bundle("Now a puzzle"), update: id })).status).toBe(503);
    env.GAMES!.put = put;
    expect(row()).toEqual({ title: "A Night Read", kind: "novel", updated_at: null });
    expect((await anybody("GET", `/api/games/${id}`)).body).toMatchObject({ title: "A Night Read" });

    // Updated to a work of another kind — and the documents from before it, read late, change nothing back.
    expect((await hazel("POST", "/api/games", { ...bundle("Now a puzzle"), update: id })).status).toBe(200);
    expect(row()).toEqual({ title: "Now a puzzle", kind: "game", updated_at: later });
    await stand(db, before);
    expect(row()).toEqual({ title: "Now a puzzle", kind: "game", updated_at: later });
  });

  test("one a keeper picked says so first; updated, it is off the lists until a keeper has looked again", async () => {
    const keeper = person("keeper0000000001", "keeper", "9001");
    const hazel = person("maker00000000001", "hazel");
    const id = await shown(hazel, "A Night Read", NOVEL);
    const other = await shown(hazel, "Another", NOVEL);
    await likes(other, 3);
    vi.setSystemTime(NOW + 3_600_000);
    await keeper("POST", `/api/admin/works/${id}/picked`, { picked: true });
    expect(idsOf(await anybody("GET", "/api/lists/novel"))).toEqual([id]);

    // Its maker is told what updating does, and nothing is changed.
    const mended = { ...bundle("A Night Read", { story: { start: { text: "Twice." } } }), update: id };
    expect(await hazel("POST", "/api/games", mended)).toMatchObject({ status: 409, body: { picked: true } });
    expect((await anybody("GET", `/api/games/${id}`)).body.game.data.story.start.text).toBe("Once.");
    expect(idsOf(await anybody("GET", "/api/lists/novel"))).toEqual([id]);

    expect((await hazel("POST", "/api/games", { ...mended, unlist: true })).body).toMatchObject({ id, updated: true, unlisted: true });
    expect(idsOf(await anybody("GET", "/api/lists/novel"))).toEqual([]);
    // Still on its maker's page, and at its address.
    expect(idsOf(await anybody("GET", "/api/makers/hazel"))).toContain(id);
    // The keepers see it first among what is not picked, marked — whatever the others' points.
    const waiting = (await keeper("GET", "/api/admin/works")).body.works as { id: string; picked: boolean; repick: boolean }[];
    expect(waiting.map((work) => [work.id, work.picked, work.repick])).toEqual([
      [id, false, true],
      [other, false, false],
    ]);
    // Updated again while it waits, it says nothing more and waits on.
    expect((await hazel("POST", "/api/games", mended)).body).toMatchObject({ updated: true, unlisted: false });
    expect((await keeper("GET", "/api/admin/works")).body.works[0]).toMatchObject({ id, repick: true });

    // A keeper who read the list before the update and picks now picks nothing: nobody saw what it is.
    expect(await keeper("POST", `/api/admin/works/${id}/picked`, { picked: true, seen: new Date(NOW).toISOString() })).toMatchObject({
      status: 409,
      body: { updated: true },
    });
    expect(idsOf(await anybody("GET", "/api/lists/novel"))).toEqual([]);
    const seen = (await keeper("GET", "/api/admin/works")).body.works[0].updated as string;

    // Its points do not list it while it waits, where points list a work by themselves: a keeper chose what it was.
    await likes(id, 3);
    await keeper("POST", "/api/admin/settings", { listByPoints: "auto", minPoints: 3 });
    expect(idsOf(await anybody("GET", "/api/lists/novel"))).toEqual([other]);

    // Nor does anybody pick it in its first minute: what they read may still be what it was.
    expect(await keeper("POST", `/api/admin/works/${id}/picked`, { picked: true, seen })).toMatchObject({ status: 409, body: { updated: true } });
    vi.setSystemTime(Date.now() + 61_000);
    expect((await keeper("POST", `/api/admin/works/${id}/picked`, { picked: true, seen })).status).toBe(200);
    expect(idsOf(await anybody("GET", "/api/lists/novel"))).toEqual([id, other]);
    expect((await keeper("GET", "/api/admin/works")).body.works.find((work: { id: string }) => work.id === id)).toMatchObject({ picked: true, repick: false });
  });
});

describe("the site's lists", () => {
  test("a work is on a list when a keeper picked it, among those its maker shows, by its kind", async () => {
    const keeper = person("keeper0000000001", "keeper", "9001");
    const hazel = person("maker00000000001", "Hazel_x");
    const novel = await shown(hazel, "A Night Read", NOVEL);
    const puzzle = await shown(hazel, "Lantern Night");
    const unshown = ((await hazel("POST", "/api/games", bundle("Kept to myself", NOVEL))).body as { id: string }).id;
    await hazel("POST", `/api/games/${unshown}/shown`, { shown: false });

    expect(idsOf(await anybody("GET", "/api/lists/novel"))).toEqual([]);
    expect((await anybody("GET", "/api/lists/films")).status).toBe(404);
    // What a keeper chooses from: every work its maker shows, and no other.
    const choice = await keeper("GET", "/api/admin/works");
    expect(choice.body.settings).toEqual({ listByPoints: "off", minPoints: 10 });
    expect(idsOf(choice).sort()).toEqual([novel, puzzle].sort());
    expect(choice.body.works.find((work: { id: string }) => work.id === novel)).toMatchObject({
      title: "A Night Read",
      kind: "novel",
      author: "@Hazel_x",
      points: 0,
      picked: false,
      hidden: false,
      reported: 0,
      muchReported: false,
      listed: false,
    });

    expect((await hazel("POST", `/api/admin/works/${novel}/picked`, { picked: true })).status).toBe(403);
    expect(await keeper("POST", `/api/admin/works/${novel}/picked`, { picked: "yes" })).toMatchObject({ status: 400, body: { field: "picked" } });
    expect((await keeper("POST", `/api/admin/works/${unshown}/picked`, { picked: true })).status).toBe(404);
    expect(await keeper("POST", `/api/admin/works/${novel}/picked`, { picked: true })).toEqual({ status: 200, body: { ok: true, picked: true } });
    expect((await keeper("POST", `/api/admin/works/${puzzle}/picked`, { picked: true })).status).toBe(200);

    expect((await anybody("GET", "/api/lists/novel")).body).toEqual({
      kind: "novel",
      works: [
        {
          id: novel,
          title: "A Night Read",
          kind: "novel",
          path: `/games/Hazel_x/${novel}`,
          author: "@Hazel_x",
          likeCount: 0,
          commentCount: 0,
          created: new Date(NOW).toISOString(),
          points: 0,
          picked: true,
        },
      ],
    });
    expect(idsOf(await anybody("GET", "/api/lists/game"))).toEqual([puzzle]);
    expect(idsOf(await anybody("GET", "/api/lists/rpg"))).toEqual([]);
    // The shelf of the front page is the same list, of every kind or of one.
    expect(idsOf(await anybody("GET", "/api/community/games")).sort()).toEqual([novel, puzzle].sort());
    expect(idsOf(await anybody("GET", "/api/community/games?kind=game"))).toEqual([puzzle]);
    expect((await anybody("GET", "/api/community/games?kind=films")).status).toBe(400);
    expect((await keeper("GET", "/api/admin/works")).body.works.find((work: { id: string }) => work.id === novel)).toMatchObject({
      picked: true,
      listed: true,
    });

    // Its maker takes it off their page: it is on no list, picked or not — and back on when shown again.
    await hazel("POST", `/api/games/${novel}/shown`, { shown: false });
    expect(idsOf(await anybody("GET", "/api/lists/novel"))).toEqual([]);
    await hazel("POST", `/api/games/${novel}/shown`, { shown: true });
    expect(idsOf(await anybody("GET", "/api/lists/novel"))).toEqual([novel]);
    // Kept off by a keeper, its maker set aside, unpicked: each takes it off.
    await keeper("POST", `/api/community/games/${novel}/hidden`, { hidden: true });
    expect(idsOf(await anybody("GET", "/api/lists/novel"))).toEqual([]);
    await keeper("POST", `/api/community/games/${novel}/hidden`, { hidden: false });
    db.raw.prepare("UPDATE users SET blocked = 1 WHERE id = 'maker00000000001'").run();
    expect(idsOf(await anybody("GET", "/api/lists/novel"))).toEqual([]);
    db.raw.prepare("UPDATE users SET blocked = 0 WHERE id = 'maker00000000001'").run();
    expect((await keeper("POST", `/api/admin/works/${novel}/picked`, { picked: false })).status).toBe(200);
    expect(idsOf(await anybody("GET", "/api/lists/novel"))).toEqual([]);
  });

  test("listing by points is off until a keeper turns it on, and asks the points they say", async () => {
    const keeper = person("keeper0000000001", "keeper", "9001");
    const hazel = person("maker00000000001", "hazel");
    const liked = await shown(hazel, "Much liked", NOVEL);
    const picked = await shown(hazel, "Chosen", NOVEL);
    const unshown = ((await hazel("POST", "/api/games", bundle("Liked, kept to myself", NOVEL))).body as { id: string }).id;
    await hazel("POST", `/api/games/${unshown}/shown`, { shown: false });
    await likes(liked, 4);
    await likes(unshown, 4);
    await keeper("POST", `/api/admin/works/${picked}/picked`, { picked: true });
    const novels = async () => idsOf(await anybody("GET", "/api/lists/novel"));

    expect(await novels()).toEqual([picked]);
    expect((await hazel("POST", "/api/admin/settings", { listByPoints: "auto" })).status).toBe(403);
    expect(await keeper("POST", "/api/admin/settings", { listByPoints: "always" })).toMatchObject({ status: 400, body: { field: "listByPoints" } });
    expect(await keeper("POST", "/api/admin/settings", { minPoints: 0 })).toMatchObject({ status: 400, body: { field: "minPoints" } });
    expect(await keeper("POST", "/api/admin/settings", { minPoints: 2.5 })).toMatchObject({ status: 400, body: { field: "minPoints" } });
    expect((await keeper("POST", "/api/admin/settings", {})).status).toBe(400);

    // On, at ten points: four are not enough.
    expect((await keeper("POST", "/api/admin/settings", { listByPoints: "auto" })).body).toEqual({ listByPoints: "auto", minPoints: 10 });
    expect(await novels()).toEqual([picked]);
    // At four: it is listed by itself, after the keepers' picks — and never a work its maker does not show.
    expect((await keeper("POST", "/api/admin/settings", { minPoints: 4 })).body).toEqual({ listByPoints: "auto", minPoints: 4 });
    expect(await novels()).toEqual([picked, liked]);
    expect((await keeper("GET", "/api/admin/settings")).body).toEqual({ listByPoints: "auto", minPoints: 4 });
    // Asking a keeper's approval: it waits to be picked (the keeper's list says its points), and is listed then.
    await keeper("POST", "/api/admin/settings", { listByPoints: "approve" });
    expect(await novels()).toEqual([picked]);
    expect((await keeper("GET", "/api/admin/works")).body.works.find((work: { id: string }) => work.id === liked)).toMatchObject({ points: 4, listed: false });
    await keeper("POST", `/api/admin/works/${liked}/picked`, { picked: true });
    expect((await novels()).sort()).toEqual([picked, liked].sort());
    // Off again: picks alone.
    await keeper("POST", `/api/admin/works/${liked}/picked`, { picked: false });
    // What a keeper chooses from has those not picked first (the most liked at the head), then the picks.
    const fresh = await shown(hazel, "Shown just now", NOVEL);
    expect(idsOf(await keeper("GET", "/api/admin/works"))).toEqual([liked, fresh, picked]);
    await keeper("POST", "/api/admin/settings", { listByPoints: "off" });
    expect(await novels()).toEqual([picked]);
  });

  test("the keepers see how far people went: opened, ended, liked, shared on, left to make", async () => {
    const keeper = person("keeper0000000001", "keeper", "9001");
    const hazel = person("maker00000000001", "hazel");
    const id = await shown(hazel, "A Night Read", NOVEL);
    const seen = (what: string) => asked("POST", `/api/games/${id}/seen`, { origin: SITE }, { what });
    for (const what of ["open", "open", "open", "end", "end", "share", "make"]) expect((await seen(what)).status).toBe(200);
    await likes(id, 2);
    // Something of long ago counts for the month no more.
    db.raw.prepare("INSERT INTO path_counts (day, game_id, what, n) VALUES ('2026-10-01', ?, 'open', 50)").run(id);
    db.raw.prepare("INSERT INTO path_counts (day, game_id, what, n) VALUES ('2026-11-20', ?, 'open', 7)").run(id);
    expect((await hazel("GET", "/api/admin/counts")).status).toBe(403);
    expect((await keeper("GET", "/api/admin/counts")).body).toEqual({
      week: { open: 3, end: 2, like: 2, share: 1, make: 1 },
      month: { open: 10, end: 2, like: 2, share: 1, make: 1 },
      works: [{ id, title: "A Night Read", path: `/p/${id}`, open: 10, end: 2, share: 1, make: 1 }],
    });
  });

  test("a site with no database has empty lists", async () => {
    env = { GAMES: env.GAMES! };
    expect((await anybody("GET", "/api/lists/novel")).body).toEqual({ kind: "novel", works: [] });
  });
});
