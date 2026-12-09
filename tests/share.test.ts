// The sharing service, run as the site runs it but with a Map to keep things in: a game is shared, played from its
// address, made again from, reported, and taken down — and nothing is listed for anybody to browse.
import { describe, expect, test } from "vitest";
import { MOST_BYTES, MOST_SHARED_A_DAY, check, handle, nameProblem, type Env, type Store } from "../share/api.ts";
import { game, levels } from "./helpers.ts";

function memory(): Store & { kept: Map<string, string> } {
  const kept = new Map<string, string>();
  return {
    kept,
    get: async (key) => kept.get(key) ?? null,
    put: async (key, value) => void kept.set(key, value),
    delete: async (key) => void kept.delete(key),
    list: async ({ prefix, limit }) => ({
      keys: [...kept.keys()]
        .filter((name) => name.startsWith(prefix))
        .slice(0, limit ?? 1000)
        .map((name) => ({ name })),
    }),
  };
}

const bundle = (id = "lantern-keeper") => ({ game: JSON.parse(JSON.stringify(game(id))), levels: levels(game(id)).slice(0, 2) });
const ask = async (env: Env, method: string, path: string, body?: unknown, key?: string, ip = "203.0.113.7") => {
  const response = await handle(
    new Request(`https://example.test${path}`, {
      method,
      headers: { "cf-connecting-ip": ip, ...(key ? { authorization: `Bearer ${key}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    env,
  );
  return { status: response.status, body: (await response.json()) as any, headers: response.headers };
};

describe("checking a game", () => {
  test("a game that works passes; one that does not is told what is wrong, as its author is to read it", () => {
    expect(check(bundle())).toMatchObject({ ok: true, problems: [] });
    const broken = bundle();
    broken.game.rules[0].do = [{ fly: {} }];
    const told = check(broken);
    expect(told.ok).toBe(false);
    expect(told.problems.join("\n")).toMatch(/game: rules\.0\.do/);
    expect(check({ game: {} }).problems[0]).toContain("at least one level");
    expect(check("nonsense").problems[0]).toContain("there is no game");
  });

  test("it is answered without anything to keep games in", async () => {
    const { status, body } = await ask({}, "POST", "/api/check", bundle());
    expect(status).toBe(200);
    expect(body.ok).toBe(true);
    expect((await ask({}, "POST", "/api/games", bundle())).status).toBe(503);
  });
});

describe("sharing a game", () => {
  test("it gets an address nobody can guess and a key told once; the address plays it and says who made it", async () => {
    const env = { GAMES: memory(), SHARE_WITHOUT_SIGN_IN: "1" };
    const made = await ask(env, "POST", "/api/games", { ...bundle(), name: "Hazel" });
    expect(made.status).toBe(201);
    expect(made.body.id).toMatch(/^[A-Za-z0-9]{12}$/);
    expect(made.body.path).toBe(`/p/${made.body.id}`);
    expect(made.body.key).toMatch(/^[A-Za-z0-9]{32}$/);
    expect(made.body.author).toBe("Hazel");

    const got = await ask(env, "GET", `/api/games/${made.body.id}`);
    expect(got.status).toBe(200);
    expect(got.body).toMatchObject({ id: made.body.id, title: "Lantern Keeper", author: "Hazel" });
    expect(got.body.levels).toHaveLength(2);
    expect(got.body.owner, "whose it is never leaves").toBeUndefined();
    expect(got.headers.get("x-robots-tag")).toBe("noindex");
    // The key itself is nowhere in what is kept: only its hash.
    expect([...env.GAMES.kept.values()].join("")).not.toContain(made.body.key);
    // Two games never share an address.
    const again = await ask(env, "POST", "/api/games", bundle(), made.body.key);
    expect(again.body.id).not.toBe(made.body.id);
    expect(again.body.key, "a key already held is not told again").toBeUndefined();
    expect(again.body.author, "and the name goes with the key").toBe("Hazel");
  });

  test("nothing lists the games: an address is the only way in", async () => {
    const env = { GAMES: memory(), SHARE_WITHOUT_SIGN_IN: "1" };
    await ask(env, "POST", "/api/games", bundle());
    expect((await ask(env, "GET", "/api/games")).status).toBe(404);
    expect((await ask(env, "GET", "/api/games/aaaaaaaaaaaa")).status).toBe(404);
  });

  test("a game that does not load is not kept, and its problems are told", async () => {
    const env = { GAMES: memory(), SHARE_WITHOUT_SIGN_IN: "1" };
    const broken = bundle();
    delete broken.game.outcomes;
    const refused = await ask(env, "POST", "/api/games", broken);
    expect(refused.status).toBe(422);
    expect(refused.body.problems.length).toBeGreaterThan(0);
    expect(env.GAMES.kept.size).toBe(0);
    expect((await ask(env, "POST", "/api/games", { game: {}, levels: [] })).status).toBe(400);
  });

  test("too much is refused: a game too long, and too many in a day from one place", async () => {
    const env = { GAMES: memory(), SHARE_WITHOUT_SIGN_IN: "1" };
    const long = await handle(new Request("https://example.test/api/games", { method: "POST", body: "x".repeat(MOST_BYTES + 1) }), env);
    expect(long.status).toBe(413);
    const doc = bundle();
    for (let i = 0; i < MOST_SHARED_A_DAY; i++) expect((await ask(env, "POST", "/api/games", doc)).status).toBe(201);
    expect((await ask(env, "POST", "/api/games", doc)).status).toBe(429);
    expect((await ask(env, "POST", "/api/games", doc, undefined, "198.51.100.9")).status, "somebody elsewhere still can").toBe(201);
    expect([...env.GAMES.kept.keys()].join(" "), "an address is counted by its hash, never kept").not.toContain("203.0.113.7");
  });
});

describe("who made it", () => {
  test("a name belongs to the first key that takes it, however it is written", async () => {
    const env = { GAMES: memory(), SHARE_WITHOUT_SIGN_IN: "1" };
    const first = await ask(env, "POST", "/api/games", { ...bundle(), name: "Hazel Wood" });
    const other = await ask(env, "POST", "/api/games", { ...bundle(), name: "hazel_wood" });
    expect(other.status).toBe(409);
    expect(other.body.field).toBe("name");
    // The same key shares under it again, and cannot change it.
    const more = await ask(env, "POST", "/api/games", { ...bundle(), name: "Somebody Else" }, first.body.key);
    expect(more.body.author).toBe("Hazel Wood");
    expect((await ask(env, "POST", "/api/games", bundle(), "not-a-key-anybody-was-given")).status).toBe(403);
  });

  test("a name is letters, and not one that borrows somebody's standing", () => {
    expect(nameProblem("Hazel")).toBeUndefined();
    expect(nameProblem("さとし")).toBeUndefined();
    expect(nameProblem("a")).toContain("2 to 24");
    expect(nameProblem("<b>bold</b>")).toContain("letters and digits");
    expect(nameProblem("https://x.test")).toContain("letters and digits");
    expect(nameProblem("MulmoGames Official")).toContain("kept");
    expect(nameProblem("Ｎｉｎｔｅｎｄｏ")).toContain("kept");
  });

  test("a game made from another says which, and whose", async () => {
    const env = { GAMES: memory(), SHARE_WITHOUT_SIGN_IN: "1" };
    const first = await ask(env, "POST", "/api/games", { ...bundle(), name: "Hazel" });
    const second = await ask(env, "POST", "/api/games", { ...bundle(), name: "Rowan", from: first.body.id }, undefined, "198.51.100.9");
    const got = await ask(env, "GET", `/api/games/${second.body.id}`);
    expect(got.body.from).toEqual({ id: first.body.id, title: "Lantern Keeper", author: "Hazel" });
    expect(got.body.author).toBe("Rowan");
  });

  test("the key lists what was shared with it", async () => {
    const env = { GAMES: memory(), SHARE_WITHOUT_SIGN_IN: "1" };
    const first = await ask(env, "POST", "/api/games", { ...bundle(), name: "Hazel" });
    await ask(env, "POST", "/api/games", bundle("mosaic-drop"), first.body.key);
    const mine = await ask(env, "GET", "/api/owner", undefined, first.body.key);
    expect(mine.body.name).toBe("Hazel");
    expect(mine.body.games.map((g: any) => g.title)).toEqual(["Lantern Keeper", "Mosaic Drop"]);
    expect((await ask(env, "GET", "/api/owner", undefined, "wrong")).status).toBe(403);
  });
});

describe("taking a game down", () => {
  test("whoever shared it can, and nobody else", async () => {
    const env = { GAMES: memory(), SHARE_WITHOUT_SIGN_IN: "1", ADMIN_TOKEN: "keeper-of-the-site" };
    const made = await ask(env, "POST", "/api/games", bundle());
    expect((await ask(env, "DELETE", `/api/games/${made.body.id}`)).status).toBe(403);
    expect((await ask(env, "DELETE", `/api/games/${made.body.id}`, undefined, "somebody-else")).status).toBe(403);
    expect((await ask(env, "DELETE", `/api/games/${made.body.id}`, undefined, made.body.key)).status).toBe(200);
    expect((await ask(env, "GET", `/api/games/${made.body.id}`)).status).toBe(404);
    expect((await ask(env, "GET", "/api/owner", undefined, made.body.key)).body.games).toEqual([]);
  });

  test("a report reaches whoever keeps the site, who can take the game down; the report goes with it", async () => {
    const env = { GAMES: memory(), SHARE_WITHOUT_SIGN_IN: "1", ADMIN_TOKEN: "keeper-of-the-site" };
    const made = await ask(env, "POST", "/api/games", { ...bundle(), name: "Hazel" });
    expect((await ask(env, "POST", `/api/games/${made.body.id}/report`, { reason: "" })).status).toBe(400);
    expect((await ask(env, "POST", `/api/games/${made.body.id}/report`, { reason: "It says unkind things. " + "x".repeat(900) })).status).toBe(201);
    expect((await ask(env, "POST", "/api/games/aaaaaaaaaaaa/report", { reason: "nothing there" })).status).toBe(404);

    expect((await ask(env, "GET", "/api/reports")).status).toBe(403);
    expect((await ask(env, "GET", "/api/reports", undefined, made.body.key)).status, "a maker's key is not the keeper's").toBe(403);
    const seen = await ask(env, "GET", "/api/reports", undefined, "keeper-of-the-site");
    expect(seen.body.reports).toHaveLength(1);
    expect(seen.body.reports[0]).toMatchObject({ id: made.body.id, title: "Lantern Keeper", author: "Hazel" });
    expect(seen.body.reports[0].reason.length).toBe(500);

    // A token that is nearly the keeper's is nobody's; a report is set aside by its key, however its colon is written.
    expect((await ask(env, "GET", "/api/reports", undefined, "keeper-of-the-sitE")).status).toBe(403);
    expect((await ask(env, "GET", "/api/reports", undefined, "keeper-of-the-site-and-more")).status).toBe(403);
    expect((await ask(env, "POST", `/api/games/${made.body.id}/report`, { reason: "again" })).status).toBe(201);
    const two = (await ask(env, "GET", "/api/reports", undefined, "keeper-of-the-site")).body.reports;
    expect(two).toHaveLength(2);
    expect((await ask(env, "DELETE", `/api/reports/${encodeURIComponent(two[0].key)}`, undefined, "keeper-of-the-site")).status).toBe(200);
    expect((await ask(env, "DELETE", `/api/reports/${two[1].key}`, undefined, "keeper-of-the-site")).status).toBe(200);
    expect((await ask(env, "GET", "/api/reports", undefined, "keeper-of-the-site")).body.reports).toEqual([]);
    expect((await ask(env, "POST", `/api/games/${made.body.id}/report`, { reason: "once more" })).status).toBe(201);
    expect((await ask(env, "DELETE", `/api/games/${made.body.id}`, undefined, "keeper-of-the-site")).status).toBe(200);
    expect((await ask(env, "GET", "/api/reports", undefined, "keeper-of-the-site")).body.reports).toEqual([]);
  });

  test("with no keeper's token set, nobody is the keeper", async () => {
    const env = { GAMES: memory(), SHARE_WITHOUT_SIGN_IN: "1" };
    expect((await ask(env, "GET", "/api/reports", undefined, "")).status).toBe(403);
    expect((await ask(env, "GET", "/api/reports", undefined, "undefined")).status).toBe(403);
  });
});
