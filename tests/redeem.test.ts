// Points turned into something (share/redeem.ts): creator points that have waited long enough, asked for by whoever
// earned them, held in the ledger at once, and seen to by the keeper. The database is SQLite behind the calls the
// site makes of D1.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { handle, type Env } from "../share/api.ts";
import { MOST_WAITING, VEST_DAYS, rewardsOf } from "../share/redeem.ts";
import { database } from "./sqlite.ts";

const NOW = Date.parse("2026-12-08T10:00:00Z");
const DAY = 86_400_000;
const HERE = "https://example.test";
const KEEPER = "keeper-of-the-site";
const REWARDS = JSON.stringify([
  { id: "card-500", label: "Gift card, 500", points: 50 },
  { id: "card-1000", label: "Gift card, 1000", points: 100 },
]);

let env: Env;
const db = () => (env.SCORES as ReturnType<typeof database>).raw;
beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  env = { SCORES: database(), X_CLIENT_ID: "client", ADMIN_TOKEN: KEEPER, REDEEM_REWARDS: REWARDS };
});
afterEach(() => void vi.useRealTimers());

type Answer = { status: number; body: any };
const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Answer> => {
  const response = await handle(new Request(`${HERE}${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), env);
  return { status: response.status, body: await response.json() };
};
const keeper = (method: string, path: string, body?: unknown) => call(method, path, body, { authorization: `Bearer ${KEEPER}` });
let rows = 0;
/** Points somebody earned so many days ago: rows as the likes of a game write them. */
const earned = (userId: string, points: number, daysAgo: number, status = "pending", game = "game1") =>
  db()
    .prepare(
      "INSERT INTO point_ledger (id, user_id, bucket, game_id, kind, source_key, delta, status, created_at) VALUES (?, ?, 'creator', ?, 'earn_like', ?, ?, ?, ?)",
    )
    .run(`row${++rows}`, userId, game, `like:${game}:${rows}`, points, status, new Date(NOW - daysAgo * DAY).toISOString());
const signedIn = async (id: string, named: string, token: string) => {
  const at = new Date(NOW).toISOString();
  db()
    .prepare("INSERT INTO users (id, handle, handle_lower, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(id, named, named.toLowerCase(), named, at, at);
  const hash = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))).toString("hex");
  db()
    .prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
    .run(hash, id, NOW / 1000 + 30 * DAY, at);
  const headers = { cookie: `__Host-mg_session=${token}`, origin: HERE };
  return {
    points: () => call("GET", "/api/points", undefined, headers),
    ask: (reward: string) => call("POST", "/api/redemptions", { reward }, headers),
  };
};
const ledger = (userId: string) =>
  db().prepare("SELECT kind, source_key, delta, status FROM point_ledger WHERE user_id = ? AND kind LIKE 'redeem%' ORDER BY rowid").all(userId);

describe("what there is to spend", () => {
  test("points wait before they can be spent: only what was earned long enough ago is there, and asking is what ripens it", async () => {
    const sato = await signedIn("user000000000001", "Sato_K", "t".repeat(40));
    earned("user000000000001", 60, VEST_DAYS + 1);
    earned("user000000000001", 30, VEST_DAYS - 1);
    earned("user000000000001", 500, 40, "void");
    const first = await sato.points();
    expect(first.body).toMatchObject({ creator: { total: 90, available: 60, waiting: 30 }, player: { total: 0 }, vestDays: VEST_DAYS, redeem: true });
    expect(first.body.rewards).toEqual(JSON.parse(REWARDS));
    expect(first.body.redemptions).toEqual([]);
    expect(db().prepare("SELECT status, delta FROM point_ledger ORDER BY rowid").all()).toEqual([
      { status: "confirmed", delta: 60 },
      { status: "pending", delta: 30 },
      { status: "void", delta: 500 },
    ]);
    // Two days on, the rest has waited long enough.
    vi.setSystemTime(NOW + 2 * DAY);
    expect((await sato.points()).body.creator).toEqual({ total: 90, available: 90, waiting: 0 });
  });

  test("a point taken back counts against what can be spent at once, ripe or not", async () => {
    const sato = await signedIn("user000000000001", "Sato_K", "t".repeat(40));
    earned("user000000000001", 60, VEST_DAYS + 1);
    earned("user000000000001", 10, 1);
    // The like of yesterday is taken back today: its row is as young as it is.
    earned("user000000000001", -10, 0);
    expect((await sato.points()).body.creator).toEqual({ total: 60, available: 50, waiting: 10 });
  });

  test("it is somebody signed in's, and a site told of nothing to ask for offers nothing", async () => {
    expect(await call("GET", "/api/points")).toMatchObject({ status: 401, body: { signIn: true } });
    const sato = await signedIn("user000000000001", "Sato_K", "t".repeat(40));
    earned("user000000000001", 60, 30);
    for (const said of [
      undefined,
      "",
      "not json",
      '{"id":"x"}',
      '[{"id":"Bad Id","label":"x","points":5},{"id":"x","label":"","points":5},{"id":"y","label":"y","points":0}]',
    ]) {
      env = { ...env, REDEEM_REWARDS: said };
      expect(rewardsOf(env)).toEqual([]);
      expect((await sato.points()).body).toMatchObject({ redeem: false, rewards: [], creator: { available: 60 } });
      expect((await sato.ask("card-500")).status).toBe(404);
    }
    expect(db().prepare("SELECT COUNT(*) AS n FROM redemptions").get()).toEqual({ n: 0 });
    expect((await call("GET", "/api/points", undefined, {})).status).toBe(401);
    env = { REDEEM_REWARDS: REWARDS };
    expect((await call("GET", "/api/points")).status).toBe(503);
  });
});

describe("asking for something", () => {
  test("the points are held at once, in the ledger, and the balance is the ledger still", async () => {
    const sato = await signedIn("user000000000001", "Sato_K", "t".repeat(40));
    earned("user000000000001", 120, 30);
    const asked = await sato.ask("card-500");
    expect(asked).toMatchObject({
      status: 201,
      body: { points: 50, reward: "card-500", label: "Gift card, 500", status: "requested", available: 70, total: 70 },
    });
    expect(ledger("user000000000001")).toEqual([{ kind: "redeem_hold", source_key: `redeem:${asked.body.id}`, delta: -50, status: "confirmed" }]);
    expect(db().prepare("SELECT creator_points FROM users").get()).toEqual({ creator_points: 70 });
    const mine = await sato.points();
    expect(mine.body.creator).toEqual({ total: 70, available: 70, waiting: 0 });
    expect(mine.body.redemptions).toMatchObject([{ id: asked.body.id, points: 50, label: "Gift card, 500", status: "requested" }]);
  });

  test("what is not there to spend is not spent: too few points, points still waiting, two requests for the same points", async () => {
    const sato = await signedIn("user000000000001", "Sato_K", "t".repeat(40));
    earned("user000000000001", 40, 30);
    earned("user000000000001", 100, 1);
    expect(await sato.ask("card-500")).toMatchObject({ status: 409, body: { available: 40 } });
    expect(db().prepare("SELECT COUNT(*) AS n FROM redemptions").get()).toEqual({ n: 0 });
    earned("user000000000001", 70, 30);
    // 110 can be spent: one of 100 and then none of 50; sent together, the same.
    const both = await Promise.all([sato.ask("card-1000"), sato.ask("card-1000")]);
    expect(both.map((one) => one.status).sort()).toEqual([201, 409]);
    expect((await sato.ask("card-500")).status).toBe(409);
    expect((await sato.points()).body.creator).toEqual({ total: 110, available: 10, waiting: 100 });
    expect(db().prepare("SELECT COUNT(*) AS n FROM redemptions").get()).toEqual({ n: 1 });
  });

  test("only from a page of this site, by an account not set aside, for something there is, and so many at a time", async () => {
    const sato = await signedIn("user000000000001", "Sato_K", "t".repeat(40));
    earned("user000000000001", 1000, 30);
    const cookie = { cookie: `__Host-mg_session=${"t".repeat(40)}` };
    expect((await call("POST", "/api/redemptions", { reward: "card-500" }, cookie)).status).toBe(403);
    expect((await call("POST", "/api/redemptions", { reward: "card-500" }, { ...cookie, origin: "https://elsewhere.test" })).status).toBe(403);
    expect((await call("POST", "/api/redemptions", { reward: "card-500" }, { origin: HERE })).status).toBe(401);
    expect((await sato.ask("card-9000")).status).toBe(404);
    for (let n = 0; n < MOST_WAITING; n++) expect((await sato.ask("card-500")).status).toBe(201);
    expect((await sato.ask("card-500")).status).toBe(429);
    db().prepare("UPDATE users SET blocked = 1").run();
    expect((await sato.ask("card-500")).status).toBe(403);
  });
});

describe("the keeper sees to it", () => {
  test("requests wait in the order they came; one fulfilled is done, with a word to whoever asked", async () => {
    const sato = await signedIn("user000000000001", "Sato_K", "t".repeat(40));
    const lark = await signedIn("user000000000002", "Lark", "u".repeat(40));
    earned("user000000000001", 120, 30);
    earned("user000000000002", 120, 30);
    const first = (await sato.ask("card-500")).body.id as string;
    vi.setSystemTime(NOW + 60_000);
    const second = (await lark.ask("card-1000")).body.id as string;
    expect((await call("GET", "/api/admin/redemptions")).status).toBe(403);
    const waiting = await keeper("GET", "/api/admin/redemptions");
    expect(waiting.body.redemptions).toMatchObject([
      { id: first, userId: "user000000000001", handle: "Sato_K", points: 50, label: "Gift card, 500", status: "requested", blocked: false },
      { id: second, userId: "user000000000002", handle: "Lark", points: 100, status: "requested" },
    ]);
    expect((await keeper("POST", `/api/admin/redemptions/${first}`, { status: "approved" })).body).toEqual({ ok: true, status: "approved" });
    expect((await keeper("POST", `/api/admin/redemptions/${first}`, { status: "approved" })).status).toBe(409);
    expect((await keeper("POST", `/api/admin/redemptions/${first}`, { status: "fulfilled", note: "Sent by direct message." })).status).toBe(200);
    // Done is done: it is off the keeper's list, and nothing more becomes of it.
    expect((await keeper("POST", `/api/admin/redemptions/${first}`, { status: "rejected" })).status).toBe(409);
    expect((await keeper("GET", "/api/admin/redemptions")).body.redemptions.map((one: { id: string }) => one.id)).toEqual([second]);
    expect((await sato.points()).body).toMatchObject({
      creator: { total: 70, available: 70 },
      redemptions: [{ id: first, status: "fulfilled", note: "Sent by direct message." }],
    });
    expect(ledger("user000000000001")).toHaveLength(1);
  });

  test("one refused gives its points back, once", async () => {
    const sato = await signedIn("user000000000001", "Sato_K", "t".repeat(40));
    earned("user000000000001", 120, 30);
    const id = (await sato.ask("card-1000")).body.id as string;
    expect((await sato.points()).body.creator.available).toBe(20);
    expect((await keeper("POST", `/api/admin/redemptions/${id}`, { status: "rejected", note: "Not offered where you are." })).status).toBe(200);
    expect((await keeper("POST", `/api/admin/redemptions/${id}`, { status: "rejected" })).status).toBe(409);
    expect(ledger("user000000000001")).toEqual([
      { kind: "redeem_hold", source_key: `redeem:${id}`, delta: -100, status: "confirmed" },
      { kind: "redeem_refund", source_key: `refund:${id}`, delta: 100, status: "confirmed" },
    ]);
    expect((await sato.points()).body).toMatchObject({
      creator: { total: 120, available: 120 },
      redemptions: [{ id, status: "rejected", note: "Not offered where you are." }],
    });
    expect(db().prepare("SELECT creator_points FROM users").get()).toEqual({ creator_points: 120 });
  });

  test("what is asked wrongly is told so; a request with no hold behind it is nobody's", async () => {
    const sato = await signedIn("user000000000001", "Sato_K", "t".repeat(40));
    expect((await keeper("POST", "/api/admin/redemptions/nothing", { status: "fulfilled" })).status).toBe(404);
    expect((await keeper("POST", "/api/admin/redemptions/nothing", { status: "lost" })).status).toBe(400);
    expect((await keeper("POST", "/api/admin/redemptions/nothing", { status: "fulfilled", note: "x".repeat(501) })).status).toBe(400);
    // A request written without its hold (cut off half-way) is shown to nobody.
    const at = new Date(NOW).toISOString();
    db()
      .prepare(
        "INSERT INTO redemptions (id, user_id, points, reward, label, created_at, updated_at) VALUES ('orphan', 'user000000000001', 50, 'card-500', 'Gift card, 500', ?, ?)",
      )
      .run(at, at);
    expect((await keeper("GET", "/api/admin/redemptions")).body.redemptions).toEqual([]);
    expect((await sato.points()).body.redemptions).toEqual([]);
    // Refused all the same, it gives back nothing: there was nothing held.
    expect((await keeper("POST", "/api/admin/redemptions/orphan", { status: "rejected" })).status).toBe(200);
    expect(ledger("user000000000001")).toEqual([]);
  });
});
