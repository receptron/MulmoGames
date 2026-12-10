// Likes and comments on a shared game, and the points they earn its maker: run as the site runs them, with SQLite in
// memory, the store of shared games as a Map, and people signed in by a term written straight into the database
// (the way to X and back is tests/auth.test.ts's).
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { handle, type Env, type Store } from "../share/api.ts";
import { COMMENT_EVERY_SECONDS, COMMENT_POINTS, HOMEPAGE_MIN_POINTS, LIKE_POINTS, MOST_COMMENT, MOST_COMMENTS_A_DAY } from "../share/community.ts";
import { MOST_DETAIL, MOST_REPORTS_A_DAY_EACH, REPORTS_THAT_HIDE } from "../share/moderation.ts";
import { game, levels } from "./helpers.ts";
import { database } from "./sqlite.ts";

const NOW = Date.parse("2026-12-08T10:00:00Z");
const SITE = "https://example.test";
let db: ReturnType<typeof database>;
let env: Env;
let kept: Map<string, string>;
/** People who have not played the game they are about to like or speak of. */
let unplayed: Set<string>;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  db = database();
  kept = new Map();
  unplayed = new Set();
  const store: Store = {
    get: async (key) => kept.get(key) ?? null,
    put: async (key, value) => void kept.set(key, value),
    delete: async (key) => void kept.delete(key),
    list: async ({ prefix }) => ({ keys: [...kept.keys()].filter((name) => name.startsWith(prefix ?? "")).map((name) => ({ name })), list_complete: true }),
  };
  env = { SCORES: db, GAMES: store, X_CLIENT_ID: "client-id", ADMIN_TOKEN: "keeper-of-the-site" };
  // The keepers of this site let a work on the shelf by its points (it is off until they say so: tests/lists.test.ts).
  db.raw.prepare("INSERT INTO site_settings (name, value, updated_at) VALUES ('listByPoints', 'auto', ?)").run(new Date(NOW).toISOString());
});
afterEach(() => void vi.useRealTimers());

type Answer = { status: number; body: any };
/** Somebody signed in: an account at X of some age, and a term whose cookie their requests carry. */
function person(id: string, handleAtX: string, madeAtX = "2015-03-01T00:00:00.000Z") {
  const at = new Date(NOW).toISOString();
  const token = id.padEnd(40, "t");
  db.raw
    .prepare("INSERT INTO users (id, handle, handle_lower, display_name, avatar_url, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(id, handleAtX, handleAtX.toLowerCase(), handleAtX.toUpperCase(), `https://pbs.twimg.com/${id}.jpg`, at, at);
  db.raw
    .prepare("INSERT INTO identities (provider, provider_sub, provider_created_at, user_id, created_at) VALUES ('x', ?, ?, ?, ?)")
    .run(`x-${id}`, madeAtX, id, at);
  db.raw
    .prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
    .run(createHash("sha256").update(token).digest("hex"), id, NOW / 1000 + 86_400 * 20, at);
  return async (method: string, path: string, body?: unknown, origin: string | null = SITE): Promise<Answer> => {
    // Everybody here has played what they like and speak of, unless a test says they have not (`unplayed`).
    const spoken = /^\/api\/games\/([A-Za-z0-9]+)\/(?:like|comments)$/.exec(path);
    if (spoken && method === "POST" && !unplayed.has(id))
      db.raw.prepare("INSERT OR IGNORE INTO plays (game_id, user_id, ended, created_at) VALUES (?, ?, 1, ?)").run(spoken[1]!, id, at);
    const response = await handle(
      new Request(`${SITE}${path}`, {
        method,
        headers: { cookie: `__Host-mg_session=${token}`, ...(origin ? { origin } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      env,
    );
    const answer = { status: response.status, body: (await response.json()) as any };
    // Every work here was put on its maker's page (tests/maker.test.ts is about the ones that were not): only such
    // a work is on the shelf.
    if (method === "POST" && path === "/api/games" && answer.status === 201)
      db.raw.prepare("UPDATE game_stats SET shown = 1 WHERE game_id = ?").run(answer.body.id);
    return answer;
  };
}
const anybody = async (method: string, path: string, body?: unknown, key?: string): Promise<Answer> => {
  const response = await handle(
    new Request(`${SITE}${path}`, {
      method,
      headers: key ? { authorization: `Bearer ${key}` } : {},
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    env,
  );
  return { status: response.status, body: await response.json() };
};
const bundle = () => ({ game: JSON.parse(JSON.stringify(game("lantern-keeper"))) as unknown, levels: levels(game("lantern-keeper")).slice(0, 1) });
const points = (id: string) => (db.raw.prepare("SELECT creator_points FROM users WHERE id = ?").get(id) as { creator_points: number }).creator_points;
const ledger = () => db.raw.prepare("SELECT kind, delta, status, actor_id FROM point_ledger ORDER BY rowid").all();
const later = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000);

describe("likes", () => {
  test("a like is one a person a game, pressed again it is taken back, and each earns and returns the maker's point", async () => {
    const maker = person("maker00000000001", "maker");
    const fan = person("fan0000000000001", "fan");
    const { id } = (await maker("POST", "/api/games", bundle())).body as { id: string };
    expect((await anybody("GET", `/api/games/${id}/comments`)).body).toEqual({
      played: false,
      likeCount: 0,
      likedByMe: false,
      commentCount: 0,
      comments: [],
      signIn: true,
    });

    expect((await fan("POST", `/api/games/${id}/like`, { liked: true })).body).toEqual({ likeCount: 1, likedByMe: true });
    expect(points("maker00000000001")).toBe(LIKE_POINTS);
    expect((await fan("GET", `/api/games/${id}/comments`)).body).toMatchObject({ likeCount: 1, likedByMe: true });
    expect((await anybody("GET", `/api/games/${id}/comments`)).body).toMatchObject({ likeCount: 1, likedByMe: false });

    expect((await fan("POST", `/api/games/${id}/like`, { liked: false })).body).toEqual({ likeCount: 0, likedByMe: false });
    expect(points("maker00000000001")).toBe(0);
    // Liked again: once more a point, and never more than one at a time. Nothing in the ledger is ever taken out.
    await fan("POST", `/api/games/${id}/like`, { liked: true });
    // What is wanted is said, never "the other way".
    expect(await fan("POST", `/api/games/${id}/like`, {})).toMatchObject({ status: 400, body: { field: "liked" } });
    expect(points("maker00000000001")).toBe(LIKE_POINTS);
    expect(ledger()).toEqual([
      { kind: "earn_like", delta: 1, status: "pending", actor_id: "fan0000000000001" },
      { kind: "revoke_like", delta: -1, status: "pending", actor_id: "fan0000000000001" },
      { kind: "earn_like", delta: 1, status: "pending", actor_id: "fan0000000000001" },
    ]);
    expect(db.raw.prepare("SELECT owner_id, title, points, like_count FROM game_stats").all()).toEqual([
      { owner_id: "maker00000000001", title: "Lantern Keeper", points: 1, like_count: 1 },
    ]);
  });

  test("nobody earns from their own game, from an account at X that is new, or for a game shared with a key", async () => {
    const maker = person("maker00000000001", "maker");
    const young = person("young00000000001", "young", "2026-11-20T00:00:00.000Z");
    const { id } = (await maker("POST", "/api/games", bundle())).body as { id: string };
    expect((await maker("POST", `/api/games/${id}/like`, { liked: true })).body).toEqual({ likeCount: 1, likedByMe: true });
    expect((await young("POST", `/api/games/${id}/like`, { liked: true })).body).toEqual({ likeCount: 2, likedByMe: true });
    expect(points("maker00000000001")).toBe(0);
    // The young account's like is written down, and counts for nothing — taken back, it takes nothing back.
    expect(ledger()).toEqual([{ kind: "earn_like", delta: 1, status: "void", actor_id: "young00000000001" }]);
    await young("POST", `/api/games/${id}/like`, { liked: false });
    expect(ledger().at(-1)).toEqual({ kind: "revoke_like", delta: -1, status: "void", actor_id: "young00000000001" });
    expect(points("maker00000000001")).toBe(0);

    // A game shared with a key (by an assistant, or before signing in was needed) is liked, and earns nobody anything.
    const assisted = await handle(new Request(`${SITE}/api/games`, { method: "POST", body: JSON.stringify(bundle()) }), {
      ...env,
      X_CLIENT_ID: undefined,
      SHARE_WITHOUT_SIGN_IN: "1",
    });
    const keyed = ((await assisted.json()) as { id: string }).id;
    const fan = person("fan0000000000001", "fan");
    expect((await fan("POST", `/api/games/${keyed}/like`, { liked: true })).body).toEqual({ likeCount: 1, likedByMe: true });
    expect(db.raw.prepare("SELECT COUNT(*) AS n FROM game_stats WHERE game_id = ?").get(keyed)).toEqual({ n: 0 });
    expect(ledger()).toHaveLength(2);
  });

  test("a like is somebody signed in's, from a page of this site, of a game that is there", async () => {
    const maker = person("maker00000000001", "maker");
    const fan = person("fan0000000000001", "fan");
    const { id } = (await maker("POST", "/api/games", bundle())).body as { id: string };
    expect(await anybody("POST", `/api/games/${id}/like`, { liked: true })).toMatchObject({ status: 401, body: { signIn: true } });
    expect((await fan("POST", `/api/games/${id}/like`, { liked: true }, "https://elsewhere.test")).status).toBe(403);
    expect((await fan("POST", `/api/games/${id}/like`, { liked: true }, null)).status).toBe(403);
    expect((await fan("POST", "/api/games/Nope12345678/like")).status).toBe(404);
    db.raw.prepare("UPDATE users SET blocked = 1 WHERE id = 'fan0000000000001'").run();
    expect((await fan("POST", `/api/games/${id}/like`, { liked: true })).status).toBe(403);
    expect((await anybody("GET", `/api/games/${id}/comments`)).body.likeCount).toBe(0);
  });
});

describe("comments", () => {
  test("a comment is plain words under its writer's handle as it is now; the first on a game earns its maker points, once", async () => {
    const maker = person("maker00000000001", "maker");
    const fan = person("fan0000000000001", "Fan_X");
    const { id } = (await maker("POST", "/api/games", bundle())).body as { id: string };
    const first = await fan("POST", `/api/games/${id}/comments`, { body: "  Lovely <b>lanterns</b>\nand a second line  " });
    expect(first.status).toBe(201);
    expect(first.body.comments).toEqual([
      {
        id: first.body.id,
        handle: "Fan_X",
        displayName: "FAN_X",
        avatarUrl: "https://pbs.twimg.com/fan0000000000001.jpg",
        // Kept as written: it is the page that shows it as text.
        body: "Lovely <b>lanterns</b>\nand a second line",
        createdAt: new Date(NOW).toISOString(),
        canDelete: true,
      },
    ]);
    expect(points("maker00000000001")).toBe(COMMENT_POINTS);
    later(COMMENT_EVERY_SECONDS);
    expect((await fan("POST", `/api/games/${id}/comments`, { body: "One more thing" })).status).toBe(201);
    expect(points("maker00000000001")).toBe(COMMENT_POINTS);
    // Newest first; anybody reads them, and may delete none.
    const read = (await anybody("GET", `/api/games/${id}/comments`)).body.comments as { body: string; canDelete: boolean }[];
    expect(read.map((one) => [one.body, one.canDelete])).toEqual([
      ["One more thing", false],
      ["Lovely <b>lanterns</b>\nand a second line", false],
    ]);
    // Renamed at X: the comments are under the handle they have now. Without one for the moment, under none.
    db.raw.prepare("UPDATE users SET handle = 'fan_new', handle_lower = 'fan_new' WHERE id = 'fan0000000000001'").run();
    expect((await anybody("GET", `/api/games/${id}/comments`)).body.comments[0].handle).toBe("fan_new");
    db.raw.prepare("UPDATE users SET handle = '!' || id, handle_lower = '!' || id WHERE id = 'fan0000000000001'").run();
    expect((await anybody("GET", `/api/games/${id}/comments`)).body.comments[0].handle).toBeNull();
    expect(db.raw.prepare("SELECT comment_count, points FROM game_stats").get()).toEqual({ comment_count: 2, points: COMMENT_POINTS });
  });

  test("its writer, the game's maker and the keeper delete a comment; the points go when somebody has none left there", async () => {
    const maker = person("maker00000000001", "maker");
    const fan = person("fan0000000000001", "fan");
    const other = person("other00000000001", "other");
    const { id } = (await maker("POST", "/api/games", bundle())).body as { id: string };
    const one = (await fan("POST", `/api/games/${id}/comments`, { body: "first" })).body.id as string;
    later(COMMENT_EVERY_SECONDS);
    const two = (await fan("POST", `/api/games/${id}/comments`, { body: "second" })).body.id as string;
    const three = (await other("POST", `/api/games/${id}/comments`, { body: "third" })).body.id as string;
    expect(points("maker00000000001")).toBe(2 * COMMENT_POINTS);
    // Who sees which as theirs to delete.
    const mine = (who: Answer) =>
      (who.body.comments as { id: string; canDelete: boolean }[])
        .filter((c) => c.canDelete)
        .map((c) => c.id)
        .sort();
    expect(mine(await fan("GET", `/api/games/${id}/comments`))).toEqual([one, two].sort());
    expect(mine(await maker("GET", `/api/games/${id}/comments`))).toEqual([one, two, three].sort());

    expect((await other("DELETE", `/api/games/${id}/comments/${one}`)).status).toBe(403);
    expect((await anybody("DELETE", `/api/games/${id}/comments/${one}`)).status).toBe(401);
    expect((await fan("DELETE", `/api/games/${id}/comments/${one}`, undefined, "https://elsewhere.test")).status).toBe(403);
    // One of the fan's two goes: they still have one there, and the points stay.
    expect((await fan("DELETE", `/api/games/${id}/comments/${one}`)).body.comments).toHaveLength(2);
    expect(points("maker00000000001")).toBe(2 * COMMENT_POINTS);
    // The maker deletes the other: none left, and the points for that person's comments go.
    expect((await maker("DELETE", `/api/games/${id}/comments/${two}`)).status).toBe(200);
    expect(points("maker00000000001")).toBe(COMMENT_POINTS);
    expect((await maker("DELETE", `/api/games/${id}/comments/${two}`)).status).toBe(404);
    // The keeper, by the site's token.
    expect((await anybody("DELETE", `/api/games/${id}/comments/${three}`, undefined, "keeper-of-the-site")).status).toBe(200);
    expect(points("maker00000000001")).toBe(0);
    expect((await anybody("GET", `/api/games/${id}/comments`)).body.comments).toEqual([]);
    // Deleted is marked, not gone; and the ledger only grew.
    expect(db.raw.prepare("SELECT COUNT(*) AS n FROM comments WHERE deleted_at IS NOT NULL").get()).toEqual({ n: 3 });
    expect(ledger().map((row) => (row as { kind: string }).kind)).toEqual(["earn_comment", "earn_comment", "revoke_comment", "revoke_comment"]);
    // Commenting again earns again: what stands is what counts.
    later(COMMENT_EVERY_SECONDS);
    await fan("POST", `/api/games/${id}/comments`, { body: "back again" });
    expect(points("maker00000000001")).toBe(COMMENT_POINTS);
  });

  test("what is not a comment, and how many are too many", async () => {
    const maker = person("maker00000000001", "maker");
    const fan = person("fan0000000000001", "fan");
    const { id } = (await maker("POST", "/api/games", bundle())).body as { id: string };
    const say = (body: unknown) => fan("POST", `/api/games/${id}/comments`, { body });
    for (const not of ["", "   ", 5, "x".repeat(MOST_COMMENT + 1), "bell\u0007", "turned‮round", "nothing​there"])
      expect(await say(not)).toMatchObject({ status: 400, body: { field: "body" } });
    expect(await anybody("POST", `/api/games/${id}/comments`, { body: "hello" })).toMatchObject({ status: 401, body: { signIn: true } });
    expect((await say("字".repeat(MOST_COMMENT))).status).toBe(201);
    // One every so often, and so many a day.
    expect((await say("too soon")).status).toBe(429);
    for (let n = 1; n < MOST_COMMENTS_A_DAY; n++) {
      later(COMMENT_EVERY_SECONDS);
      expect((await say(`number ${n}`)).status).toBe(201);
    }
    later(COMMENT_EVERY_SECONDS);
    expect(await say("one too many")).toMatchObject({ status: 429, body: { error: expect.stringMatching(/a day/) } });
    later(86_400);
    expect((await say("tomorrow")).status).toBe(201);
    expect((await anybody("GET", `/api/games/${id}/comments`)).body.comments).toHaveLength(MOST_COMMENTS_A_DAY + 1);
    // The latest fifty are shown, and how many there are in all is said beside them.
    const at = new Date(NOW).toISOString();
    for (let n = 0; n < 40; n++)
      db.raw.prepare("INSERT INTO comments (id, game_id, user_id, body, created_at) VALUES (?, ?, 'fan0000000000001', 'more', ?)").run(`more${n}`, id, at);
    const many = (await anybody("GET", `/api/games/${id}/comments`)).body;
    expect([many.comments.length, many.commentCount]).toEqual([50, MOST_COMMENTS_A_DAY + 41]);
  });
});

test("a site with nowhere to keep them says it keeps none, and takes none", async () => {
  const assisted = await handle(new Request(`${SITE}/api/games`, { method: "POST", body: JSON.stringify(bundle()) }), {
    ...env,
    X_CLIENT_ID: undefined,
    SHARE_WITHOUT_SIGN_IN: "1",
  });
  const { id } = (await assisted.json()) as { id: string };
  delete env.SCORES;
  expect(await anybody("GET", `/api/games/${id}/comments`)).toEqual({ status: 200, body: { kept: false } });
  expect((await anybody("POST", `/api/games/${id}/like`, { liked: true })).status).toBe(503);
});

describe("requests that cross", () => {
  test("likes pressed together leave the ledger agreeing with the likes as they are", async () => {
    const maker = person("maker00000000001", "maker");
    const fan = person("fan0000000000001", "fan");
    const { id } = (await maker("POST", "/api/games", bundle())).body as { id: string };
    // A page says what it wants, so presses that cross end where they were meant to — as often as they are sent.
    for (const liked of [true, true, false, false, true]) {
      const answers = await Promise.all(Array.from({ length: 3 }, () => fan("POST", `/api/games/${id}/like`, { liked })));
      expect(answers.at(-1)!.body).toEqual({ likeCount: liked ? 1 : 0, likedByMe: liked });
      expect(points("maker00000000001")).toBe(liked ? LIKE_POINTS : 0);
    }
  });

  test("comments sent together do not each find the way clear, and earn once", async () => {
    const maker = person("maker00000000001", "maker");
    const fan = person("fan0000000000001", "fan");
    const { id } = (await maker("POST", "/api/games", bundle())).body as { id: string };
    const sent = await Promise.all(Array.from({ length: 6 }, (_, n) => fan("POST", `/api/games/${id}/comments`, { body: `at once ${n}` })));
    expect(sent.map((answer) => answer.status).sort()).toEqual([201, 429, 429, 429, 429, 429]);
    expect(points("maker00000000001")).toBe(COMMENT_POINTS);
    // Deleted twice over at the same moment: taken back once.
    const one = sent.find((answer) => answer.status === 201)!.body.id as string;
    await Promise.all([fan("DELETE", `/api/games/${id}/comments/${one}`), maker("DELETE", `/api/games/${id}/comments/${one}`)]);
    expect(points("maker00000000001")).toBe(0);
    expect(ledger().map((row) => (row as { kind: string }).kind)).toEqual(["earn_comment", "revoke_comment"]);
  });
});

describe("what a game has earned", () => {
  test("goes with the game when it is taken down: the rows stay, and count for nothing", async () => {
    const maker = person("maker00000000001", "maker");
    const fan = person("fan0000000000001", "fan");
    const { id } = (await maker("POST", "/api/games", bundle())).body as { id: string };
    const other = (await maker("POST", "/api/games", bundle())).body.id as string;
    await fan("POST", `/api/games/${id}/like`, { liked: true });
    await fan("POST", `/api/games/${id}/comments`, { body: "hello" });
    await fan("POST", `/api/games/${other}/like`, { liked: true });
    expect(points("maker00000000001")).toBe(2 * LIKE_POINTS + COMMENT_POINTS);
    expect((await maker("DELETE", `/api/games/${id}`)).status).toBe(200);
    // The other game's point is all that is left.
    expect(points("maker00000000001")).toBe(LIKE_POINTS);
    expect(ledger().map((row) => (row as { status: string }).status)).toEqual(["void", "void", "pending"]);
    expect(db.raw.prepare("SELECT game_id FROM game_stats").all()).toEqual([{ game_id: other }]);
    expect((await fan("POST", `/api/games/${id}/like`, { liked: true })).status).toBe(404);
  });

  test("a like that was on its way while the game was taken down earns nothing that stays", async () => {
    const maker = person("maker00000000001", "maker");
    const fan = person("fan0000000000001", "fan");
    const { id } = (await maker("POST", "/api/games", bundle())).body as { id: string };
    // The game is read, and gone by the time the like is written: taken down in between.
    const store = env.GAMES!;
    let reads = 0;
    env.GAMES = {
      ...store,
      get: async (key) => {
        const found = await store.get(key);
        if (key === `g:${id}` && ++reads === 1) await maker("DELETE", `/api/games/${id}`);
        return found;
      },
    };
    await fan("POST", `/api/games/${id}/like`, { liked: true });
    expect(points("maker00000000001")).toBe(0);
    expect(ledger().map((row) => (row as { status: string }).status)).toEqual(["void"]);
    expect(db.raw.prepare("SELECT COUNT(*) AS n FROM game_stats").get()).toEqual({ n: 0 });
  });

  test("is counted from the ledger, and the first time it reaches what the front page asks is remembered", async () => {
    const maker = person("maker00000000001", "maker");
    const { id } = (await maker("POST", "/api/games", bundle())).body as { id: string };
    const fans = Array.from({ length: HOMEPAGE_MIN_POINTS }, (_, n) => person(`fan${String(n).padStart(13, "0")}`, `fan_${n}`));
    for (const fan of fans.slice(0, -1)) await fan("POST", `/api/games/${id}/like`, { liked: true });
    expect(db.raw.prepare("SELECT points, listed_at FROM game_stats").get()).toEqual({ points: HOMEPAGE_MIN_POINTS - 1, listed_at: null });
    later(60);
    await fans.at(-1)!("POST", `/api/games/${id}/like`, { liked: true });
    const listed = new Date(NOW + 60_000).toISOString();
    expect(db.raw.prepare("SELECT points, listed_at FROM game_stats").get()).toEqual({ points: HOMEPAGE_MIN_POINTS, listed_at: listed });
    later(60);
    await fans[0]!("POST", `/api/games/${id}/like`, { liked: false });
    expect(db.raw.prepare("SELECT points, listed_at FROM game_stats").get()).toEqual({ points: HOMEPAGE_MIN_POINTS - 1, listed_at: listed });
    expect(points("maker00000000001")).toBe(HOMEPAGE_MIN_POINTS - 1);
  });
});

describe("the shelf of the front page", () => {
  const shelf = async (key?: string, all = false) =>
    (await anybody("GET", `/api/community/games${all ? "?all" : ""}`, undefined, key)).body.games as Record<string, unknown>[];
  const liked = async (id: string, by: number, from = 0) => {
    for (let n = from; n < from + by; n++)
      await person(`f${id.slice(0, 4)}${String(n).padStart(11, "0")}`, `fan_${id.slice(0, 4)}_${n}`)("POST", `/api/games/${id}/like`, { liked: true });
  };

  test("a game is listed nowhere until enough people liked it; then it is there, the most liked first, under its maker's handle", async () => {
    const maker = person("maker00000000001", "Maker_X");
    const one = (await maker("POST", "/api/games", bundle())).body.id as string;
    const two = (await maker("POST", "/api/games", bundle())).body.id as string;
    await liked(one, HOMEPAGE_MIN_POINTS - 1);
    expect(await shelf()).toEqual([]);
    await liked(one, 1, HOMEPAGE_MIN_POINTS - 1);
    expect(await shelf()).toEqual([
      {
        id: one,
        title: "Lantern Keeper",
        author: "@Maker_X",
        path: `/games/Maker_X/${one}`,
        points: HOMEPAGE_MIN_POINTS,
        likeCount: HOMEPAGE_MIN_POINTS,
        commentCount: 0,
        kind: "game",
        picked: false,
        created: expect.any(String),
      },
    ]);
    await liked(two, HOMEPAGE_MIN_POINTS + 2);
    expect((await shelf()).map((game) => game.id)).toEqual([two, one]);
    // A like taken back, and it is under what the shelf asks: off it, until it is there again.
    const first = `f${one.slice(0, 4)}${"0".repeat(11)}`;
    const token = first.padEnd(40, "t");
    await handle(
      new Request(`${SITE}/api/games/${one}/like`, {
        method: "POST",
        headers: { cookie: `__Host-mg_session=${token}`, origin: SITE },
        body: JSON.stringify({ liked: false }),
      }),
      env,
    );
    expect((await shelf()).map((game) => game.id)).toEqual([two]);
    // Its maker without a handle for the moment: by nobody in particular, at /p/. Set aside: not on the shelf.
    db.raw.prepare("UPDATE users SET handle = '!' || id, handle_lower = '!' || id WHERE id = 'maker00000000001'").run();
    expect(await shelf()).toEqual([expect.objectContaining({ id: two, path: `/p/${two}` })]);
    expect((await shelf())[0]).not.toHaveProperty("author");
    db.raw.prepare("UPDATE users SET blocked = 1 WHERE id = 'maker00000000001'").run();
    expect(await shelf()).toEqual([]);
  });

  test("the keeper takes a game off the shelf and puts it back; its address goes on working", async () => {
    const maker = person("maker00000000001", "maker");
    const id = (await maker("POST", "/api/games", bundle())).body.id as string;
    await liked(id, HOMEPAGE_MIN_POINTS);
    const hide = (hidden: unknown, key?: string) => anybody("POST", `/api/community/games/${id}/hidden`, { hidden }, key);
    expect((await hide(true)).status).toBe(403);
    expect((await maker("POST", `/api/community/games/${id}/hidden`, { hidden: true })).status).toBe(403);
    expect((await hide("yes", "keeper-of-the-site")).status).toBe(400);
    expect((await anybody("POST", "/api/community/games/Nope12345678/hidden", { hidden: true }, "keeper-of-the-site")).status).toBe(404);
    expect((await hide(true, "keeper-of-the-site")).body).toEqual({ ok: true, hidden: true });
    expect(await shelf()).toEqual([]);
    // Nobody but the keeper sees what is kept off, whatever they ask.
    expect(await shelf(undefined, true)).toEqual([]);
    expect(await shelf("keeper-of-the-site", true)).toEqual([expect.objectContaining({ id, hidden: true })]);
    expect((await anybody("GET", `/api/games/${id}`)).status).toBe(200);
    await hide(false, "keeper-of-the-site");
    expect((await shelf()).map((game) => game.id)).toEqual([id]);
    // Taken down, it is gone from the shelf with everything else.
    await maker("DELETE", `/api/games/${id}`);
    expect(await shelf()).toEqual([]);
  });

  test("a site with nowhere to keep one has an empty shelf", async () => {
    delete env.SCORES;
    expect(await anybody("GET", "/api/community/games")).toEqual({ status: 200, body: { games: [] } });
  });
});

describe("reports, and what the keeper does about them", () => {
  const KEEPER = "keeper-of-the-site";
  const queue = async () => (await anybody("GET", "/api/admin/reports", undefined, KEEPER)).body.reports as any[];
  const shelved = async () => ((await anybody("GET", "/api/community/games")).body.games as { id: string }[]).map((game) => game.id);
  const fans = (count: number, from = 0) => Array.from({ length: count }, (_, n) => person(`rep${String(from + n).padStart(13, "0")}`, `rep_${from + n}`));

  test("a report is somebody signed in's, of something that is there, one a person a thing", async () => {
    const maker = person("maker00000000001", "maker");
    const fan = person("fan0000000000001", "fan");
    const { id } = (await maker("POST", "/api/games", bundle())).body as { id: string };
    const about = { targetType: "game", targetId: id, reason: "spam" };
    expect(await anybody("POST", "/api/reports", about)).toMatchObject({ status: 401, body: { signIn: true } });
    expect((await fan("POST", "/api/reports", about, "https://elsewhere.test")).status).toBe(403);
    for (const not of [
      { ...about, targetType: "user" },
      { ...about, targetId: "no such/thing" },
      { ...about, reason: "dislike" },
      { ...about, detail: "x".repeat(MOST_DETAIL + 1) },
    ])
      expect((await fan("POST", "/api/reports", not)).status).toBe(400);
    expect((await fan("POST", "/api/reports", { ...about, targetId: "Nope12345678" })).status).toBe(404);
    expect((await fan("POST", "/api/reports", { ...about, targetType: "comment" })).status).toBe(404);

    expect(await fan("POST", "/api/reports", { ...about, detail: "  the same thing, pasted over and over  " })).toEqual({ status: 201, body: { ok: true } });
    // Said again, it is the report they made: there is still one.
    expect(await fan("POST", "/api/reports", { ...about, reason: "other" })).toEqual({ status: 200, body: { ok: true, already: true } });
    expect(await queue()).toEqual([
      {
        targetType: "game",
        targetId: id,
        open: 1,
        reports: [{ reason: "spam", detail: "the same thing, pasted over and over", at: new Date(NOW).toISOString(), by: "fan" }],
        game: { id, title: "Lantern Keeper", path: `/p/${id}` },
        maker: { userId: "maker00000000001", handle: "maker", blocked: false },
        hidesFromShelf: false,
      },
    ]);
    // The queue is the keeper's alone.
    expect((await anybody("GET", "/api/admin/reports")).status).toBe(403);
    expect((await fan("GET", "/api/admin/reports")).status).toBe(403);
    // So many a day from one person.
    const more = [];
    for (let n = 0; n < MOST_REPORTS_A_DAY_EACH; n++) more.push(((await maker("POST", "/api/games", bundle())).body as { id: string }).id);
    const answers = [];
    for (const other of more) answers.push((await fan("POST", "/api/reports", { ...about, targetId: other })).status);
    expect(answers.filter((status) => status === 201)).toHaveLength(MOST_REPORTS_A_DAY_EACH - 1);
    expect(answers.at(-1)).toBe(429);
  });

  test("a game several people reported is kept off the shelf until the keeper has looked; dismissed, it is back", async () => {
    const maker = person("maker00000000001", "maker");
    const { id } = (await maker("POST", "/api/games", bundle())).body as { id: string };
    const people = fans(HOMEPAGE_MIN_POINTS);
    for (const one of people) await one("POST", `/api/games/${id}/like`, { liked: true });
    expect(await shelved()).toEqual([id]);
    for (const one of people.slice(0, REPORTS_THAT_HIDE - 1)) await one("POST", "/api/reports", { targetType: "game", targetId: id, reason: "inappropriate" });
    expect(await shelved()).toEqual([id]);
    await people[REPORTS_THAT_HIDE]!("POST", "/api/reports", { targetType: "game", targetId: id, reason: "copyright" });
    expect(await shelved()).toEqual([]);
    expect((await queue())[0]).toMatchObject({ targetId: id, open: REPORTS_THAT_HIDE, hidesFromShelf: true });
    // Its address goes on working meanwhile.
    expect((await anybody("GET", `/api/games/${id}`)).status).toBe(200);
    expect((await anybody("POST", "/api/admin/reports/dismiss", { targetType: "game", targetId: id })).status).toBe(403);
    expect((await anybody("POST", "/api/admin/reports/dismiss", { targetType: "game", targetId: id }, KEEPER)).status).toBe(200);
    expect(await queue()).toEqual([]);
    expect(await shelved()).toEqual([id]);
    // Whoever reported it has said so: the same report again opens nothing.
    expect((await people[0]!("POST", "/api/reports", { targetType: "game", targetId: id, reason: "spam" })).body).toEqual({ ok: true, already: true });
    expect(await queue()).toEqual([]);
  });

  test("the most reported comes first; taking a game down or deleting a comment closes what was said of it", async () => {
    const maker = person("maker00000000001", "maker");
    const writer = person("writer0000000001", "writer");
    const people = fans(3);
    const one = ((await maker("POST", "/api/games", bundle())).body as { id: string }).id;
    const two = ((await maker("POST", "/api/games", bundle())).body as { id: string }).id;
    const comment = (await writer("POST", `/api/games/${two}/comments`, { body: "something unkind" })).body.id as string;
    await people[0]!("POST", "/api/reports", { targetType: "game", targetId: one, reason: "spam" });
    for (const each of people) await each("POST", "/api/reports", { targetType: "comment", targetId: comment, reason: "harassment" });
    const listed = await queue();
    expect(listed.map((entry) => [entry.targetType, entry.open])).toEqual([
      ["comment", 3],
      ["game", 1],
    ]);
    expect(listed[0]).toMatchObject({
      comment: { id: comment, gameId: two, body: "something unkind", path: `/p/${two}` },
      maker: { userId: "writer0000000001", handle: "writer", blocked: false },
    });
    // The keeper deletes the comment and takes the game down, by the ways there already are.
    expect((await anybody("DELETE", `/api/games/${two}/comments/${comment}`, undefined, KEEPER)).status).toBe(200);
    expect((await anybody("DELETE", `/api/games/${one}`, undefined, KEEPER)).status).toBe(200);
    expect(await queue()).toEqual([]);
    expect(db.raw.prepare("SELECT status, COUNT(*) AS n FROM reports GROUP BY status").all()).toEqual([{ status: "actioned", n: 4 }]);
    // A game taken down takes the reports of what was said on it along: there is nothing left to delete there.
    const three = ((await maker("POST", "/api/games", bundle())).body as { id: string }).id;
    later(COMMENT_EVERY_SECONDS);
    const said = (await writer("POST", `/api/games/${three}/comments`, { body: "more of the same" })).body.id as string;
    await people[0]!("POST", "/api/reports", { targetType: "comment", targetId: said, reason: "harassment" });
    expect(await queue()).toHaveLength(1);
    await maker("DELETE", `/api/games/${three}`);
    expect(await queue()).toEqual([]);
    // And nobody reports it afterwards.
    expect((await people[1]!("POST", "/api/reports", { targetType: "comment", targetId: said, reason: "harassment" })).status).toBe(404);
  });

  test("the most reported is first however many reports there are, and a site with no way in says so", async () => {
    const maker = person("maker00000000001", "maker");
    const { id } = (await maker("POST", "/api/games", bundle())).body as { id: string };
    const other = ((await maker("POST", "/api/games", bundle())).body as { id: string }).id;
    // Many old reports of many things, written as they are kept, and then two of one game.
    const at = new Date(NOW - 3_600_000).toISOString();
    for (let n = 0; n < 150; n++)
      db.raw
        .prepare("INSERT INTO reports (id, target_type, target_id, reporter_user_id, reason, created_at) VALUES (?, 'game', ?, 'maker00000000001', 'spam', ?)")
        .run(`old${n}`, `Gone${String(n).padStart(8, "0")}`, at);
    for (const one of fans(2)) await one("POST", "/api/reports", { targetType: "game", targetId: id, reason: "spam" });
    const listed = await queue();
    expect(listed).toHaveLength(100);
    expect(listed[0]).toMatchObject({ targetId: id, open: 2 });
    // No way to sign in here: a page is told, and goes on reporting as it did before.
    delete env.X_CLIENT_ID;
    expect((await anybody("GET", `/api/games/${other}/comments`)).body.signIn).toBe(false);
  });

  test("somebody set aside shares, likes, says and reports nothing, and nothing of theirs is on the shelf — until let back", async () => {
    const maker = person("maker00000000001", "maker");
    const { id } = (await maker("POST", "/api/games", bundle())).body as { id: string };
    for (const one of fans(HOMEPAGE_MIN_POINTS)) await one("POST", `/api/games/${id}/like`, { liked: true });
    const aside = (blocked: unknown, key?: string) => anybody("POST", "/api/admin/users/blocked", { userId: "maker00000000001", blocked }, key);
    expect((await aside(true)).status).toBe(403);
    expect((await aside("yes", KEEPER)).status).toBe(400);
    expect((await anybody("POST", "/api/admin/users/blocked", { userId: "nobody0000000000", blocked: true }, KEEPER)).status).toBe(404);
    expect((await aside(true, KEEPER)).body).toEqual({ ok: true, blocked: true });
    expect(await shelved()).toEqual([]);
    expect((await maker("POST", "/api/games", bundle())).status).toBe(403);
    expect((await maker("POST", `/api/games/${id}/like`, { liked: true })).status).toBe(403);
    expect((await maker("POST", `/api/games/${id}/comments`, { body: "hello" })).status).toBe(403);
    expect((await maker("POST", "/api/reports", { targetType: "game", targetId: id, reason: "spam" })).status).toBe(403);
    await aside(false, KEEPER);
    expect(await shelved()).toEqual([id]);
    expect((await maker("POST", `/api/games/${id}/comments`, { body: "hello" })).status).toBe(201);
  });
});

describe("having played", () => {
  test("a like and a comment are for somebody who played the game: said by the page, kept by the site, and the maker's without it", async () => {
    const maker = person("maker00000000001", "maker");
    const fan = person("fan0000000000001", "fan");
    unplayed.add("fan0000000000001").add("maker00000000001");
    const { id } = (await maker("POST", "/api/games", bundle())).body as { id: string };
    // Somebody who only opened the address: neither, and the page is told why.
    expect(await fan("POST", `/api/games/${id}/like`, { liked: true })).toMatchObject({ status: 403, body: { played: false } });
    expect(await fan("POST", `/api/games/${id}/comments`, { body: "first!" })).toMatchObject({ status: 403, body: { played: false } });
    expect((await fan("GET", `/api/games/${id}/comments`)).body).toMatchObject({ played: false, likeCount: 0, commentCount: 0 });
    // Said by somebody signed in, from a page of this site.
    expect(await anybody("POST", `/api/games/${id}/played`, { ended: true })).toMatchObject({ status: 401, body: { signIn: true } });
    expect((await fan("POST", `/api/games/${id}/played`, { ended: false }, "https://elsewhere.test")).status).toBe(403);
    expect((await fan("POST", `/api/games/${id}/played`, { ended: false })).body).toEqual({ played: true });
    expect((await fan("GET", `/api/games/${id}/comments`)).body).toMatchObject({ played: true });
    expect((await fan("POST", `/api/games/${id}/like`, { liked: true })).body).toEqual({ likeCount: 1, likedByMe: true });
    expect((await fan("POST", `/api/games/${id}/comments`, { body: "read to the end" })).status).toBe(201);
    // A play that ended stays ended, whatever is said after.
    await fan("POST", `/api/games/${id}/played`, { ended: true });
    await fan("POST", `/api/games/${id}/played`, { ended: false });
    expect(db.raw.prepare("SELECT game_id, user_id, ended FROM plays").all()).toEqual([{ game_id: id, user_id: "fan0000000000001", ended: 1 }]);
    // The maker answers on their own work without playing it; nothing of a game that is not there.
    expect((await maker("GET", `/api/games/${id}/comments`)).body).toMatchObject({ played: true });
    expect((await maker("POST", `/api/games/${id}/comments`, { body: "thank you" })).status).toBe(201);
    expect((await fan("POST", "/api/games/nosuchgame00/played", { ended: true })).status).toBe(404);
  });

  test("a like given before is taken back by somebody who has not played", async () => {
    const maker = person("maker00000000001", "maker");
    const fan = person("fan0000000000001", "fan");
    const { id } = (await maker("POST", "/api/games", bundle())).body as { id: string };
    await fan("POST", `/api/games/${id}/like`, { liked: true });
    db.raw.prepare("DELETE FROM plays").run();
    expect((await fan("POST", `/api/games/${id}/like`, { liked: false })).body).toEqual({ likeCount: 0, likedByMe: false });
  });

  test("the way people take is counted by the day: a game that is there, from this site's page, one of four things", async () => {
    const maker = person("maker00000000001", "maker");
    const { id } = (await maker("POST", "/api/games", bundle())).body as { id: string };
    const seen = (what: unknown, origin: string | null = SITE, game = id) =>
      handle(new Request(`${SITE}/api/games/${game}/seen`, { method: "POST", headers: origin ? { origin } : {}, body: JSON.stringify({ what }) }), env);
    for (const what of ["open", "open", "end", "share", "make"]) expect((await seen(what)).status).toBe(200);
    expect((await seen("anything")).status).toBe(400);
    expect((await seen("open", "https://elsewhere.test")).status).toBe(403);
    expect((await seen("open", null)).status).toBe(403);
    expect((await seen("open", SITE, "nosuchgame00")).status).toBe(404);
    later(86_400);
    await seen("open");
    expect(db.raw.prepare("SELECT day, game_id, what, n FROM path_counts ORDER BY day, what").all()).toEqual([
      { day: "2026-12-08", game_id: id, what: "end", n: 1 },
      { day: "2026-12-08", game_id: id, what: "make", n: 1 },
      { day: "2026-12-08", game_id: id, what: "open", n: 2 },
      { day: "2026-12-08", game_id: id, what: "share", n: 1 },
      { day: "2026-12-09", game_id: id, what: "open", n: 1 },
    ]);
  });
});
