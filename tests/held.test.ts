// A day's play the site holds itself (share/held.ts): Letter Loom's word of the day is chosen by the site, played
// there an input at a time, and never on a page until the play has ended. The database is SQLite behind the calls
// the site makes of D1.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { handle, type Env } from "../share/api.ts";
import { secretOf } from "../share/held.ts";
import { heldGames } from "../share/held-games.ts";
import { load } from "../share/replay.ts";
import { loadGame, type GameState } from "../src/index.ts";
import { gameDoc, levelDocs } from "./helpers.ts";
import { database } from "./sqlite.ts";

const NOW = Date.parse("2026-12-08T10:00:00Z");
const TODAY = "2026-12-08";
const HERE = "https://example.test";
const SECRET = "a secret of the site's";
const { game, levels } = load(heldGames["letter-loom"]!);
const words = (game.data as { words: string[]; lexicon: string[] }).words;

let env: Env;
const db = () => (env.SCORES as ReturnType<typeof database>).raw;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  env = { SCORES: database(), X_CLIENT_ID: "client", DAILY_SECRET: SECRET, held: heldGames };
});
afterEach(() => void vi.useRealTimers());

type Answer = { status: number; body: any };
const ask = async (method: string, body?: unknown, headers: Record<string, string> = {}, path = "/api/daily/letter-loom"): Promise<Answer> => {
  const response = await handle(new Request(`${HERE}${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), env);
  return { status: response.status, body: await response.json() };
};
/** Somebody signed in, and the way they ask. */
const signedIn = async (id: string, named: string, token: string) => {
  const at = new Date(NOW).toISOString();
  db()
    .prepare("INSERT INTO users (id, handle, handle_lower, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(id, named, named.toLowerCase(), named, at, at);
  const hash = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))).toString("hex");
  db()
    .prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
    .run(hash, id, NOW / 1000 + 30 * 86_400, at);
  const headers = { cookie: `__Host-mg_session=${token}`, origin: HERE };
  const press = (key: string, day = TODAY) => ask("POST", { day, input: { type: "input.key", key } }, headers);
  return {
    get: () => ask("GET", undefined, headers),
    press,
    /** Types a word and enters it: what the last of those inputs answered. */
    guess: async (word: string): Promise<Answer> => {
      for (const letter of word) expect((await press(letter)).status).toBe(200);
      return press("enter");
    },
  };
};
const rowOf = (state: GameState, y: number) =>
  state.entities
    .filter((e) => e.type === "slot" && (e.c.pos as { y: number }).y === y)
    .sort((a, b) => (a.c.pos as { x: number }).x - (b.c.pos as { x: number }).x)
    .map((e) => e.c.mark);

describe("the day's play, held by the site", () => {
  test("the game given to the service is the one on disk, whole, and its day has a secret", () => {
    expect(heldGames["letter-loom"]!.game).toEqual(gameDoc("letter-loom"));
    expect(heldGames["letter-loom"]!.levels).toEqual(levelDocs("letter-loom"));
    expect(game.daily).toMatchObject({ level: 0, secret: { var: "answer", from: "words" } });
  });

  test("the day's word is one of the game's, the same for everybody that day, and nobody's to work out without the site's key", async () => {
    const word = await secretOf(SECRET, game, levels, TODAY);
    expect(words).toContain(word);
    // Never a word a level is drawn with: nobody's practice is the day's.
    const practised = levels.map((level) => level.vars?.answer);
    expect(practised).toContain("bloom");
    expect(await secretOf(SECRET, game, levels, TODAY)).toBe(word);
    const days = Array.from({ length: 60 }, (_, i) => new Date(NOW + i * 86_400_000).toISOString().slice(0, 10));
    const chosen = await Promise.all(days.map((day) => secretOf(SECRET, game, levels, day)));
    // Sixty days are not one word, and another key chooses otherwise.
    expect(new Set(chosen).size).toBeGreaterThan(40);
    for (const one of chosen) expect(practised).not.toContain(one);
    const others = await Promise.all(days.map((day) => secretOf("another key", game, levels, day)));
    expect(others.filter((other, i) => other === chosen[i]).length).toBeLessThan(6);
  });

  test("a site with no signing in, or no secret to choose with, holds no day; nobody signed in is told to sign in", async () => {
    expect((await ask("GET")).body).toEqual({ held: true, signIn: true });
    expect(await ask("POST", { day: TODAY, input: { type: "input.key", key: "a" } }, { origin: HERE })).toMatchObject({ status: 401, body: { signIn: true } });
    expect((await ask("GET", undefined, {}, "/api/daily/pebble-pop")).body).toEqual({ held: false });
    expect((await ask("GET", undefined, {}, "/api/daily/__proto__")).body).toEqual({ held: false });
    env = { SCORES: database(), held: heldGames, DAILY_SECRET: SECRET };
    expect((await ask("GET")).body).toEqual({ held: false });
    env = { SCORES: database(), X_CLIENT_ID: "client", held: heldGames };
    expect((await ask("GET")).body).toEqual({ held: false });
    // The secret X gave the site will do where no other was set.
    env = { SCORES: database(), X_CLIENT_ID: "client", X_CLIENT_SECRET: "x's", held: heldGames };
    expect((await ask("GET")).body).toEqual({ held: true, signIn: true });
    env = { X_CLIENT_ID: "client", DAILY_SECRET: SECRET, held: heldGames };
    expect((await ask("GET")).body).toEqual({ held: false });
  });

  test("the page is shown the play without its word: asking writes nothing, and a guess comes back as marks alone", async () => {
    const sato = await signedIn("user000000000001", "Sato_K", "t".repeat(40));
    const word = await secretOf(SECRET, game, levels, TODAY);
    const open = await sato.get();
    expect(open.body).toMatchObject({ held: true, day: TODAY, number: 1, state: { vars: { answer: "", row: 0, tries: 6, len: 5 }, outcome: null } });
    expect(JSON.stringify(open.body)).not.toContain(`"${word}"`);
    expect(db().prepare("SELECT COUNT(*) AS n FROM daily_attempts").get()).toEqual({ n: 0 });

    const wrong = words.find((other) => other !== word)!;
    const answer = await sato.guess(wrong);
    expect(answer.body).toMatchObject({ day: TODAY, changed: true, sounds: ["judge"], state: { vars: { answer: "", row: 1, typed: "" }, outcome: null } });
    // The marks are what the engine makes of the guess against the word: worked out here as the game's own rule says.
    const marks = [...wrong].map((letter, i) => {
      if (word[i] === letter) return "exact";
      const elsewhere = [...word].filter((other, j) => other === letter && wrong[j] !== letter).length;
      const before = [...wrong.slice(0, i)].filter((other, j) => other === letter && word[j] !== letter).length;
      return elsewhere > before ? "near" : "none";
    });
    expect(rowOf(answer.body.state, 0)).toEqual(marks);
    expect(JSON.stringify(answer.body)).not.toContain(`"${word}"`);
    // What is kept has the word; what is asked again is the play as it stands, still without it.
    expect(db().prepare("SELECT game_id, daily_key, user_id, inputs, status FROM daily_attempts").all()).toEqual([
      { game_id: "letter-loom", daily_key: TODAY, user_id: "user000000000001", inputs: 6, status: "playing" },
    ]);
    const again = await sato.get();
    expect(again.body.state).toEqual(answer.body.state);
    // Something that is no word changes nothing but what is typed, and says so.
    for (const letter of "zzzzz") await sato.press(letter);
    expect((await sato.press("enter")).body).toMatchObject({ changed: false, toasts: ["ZZZZZ is not a word"], state: { vars: { row: 1, typed: "zzzzz" } } });
  });

  test("the word guessed is the day's point, once; the play is then told whole, and there is no other that day", async () => {
    const sato = await signedIn("user000000000001", "Sato_K", "t".repeat(40));
    const word = await secretOf(SECRET, game, levels, TODAY);
    const won = await sato.guess(word);
    expect(won.body).toMatchObject({
      changed: true,
      sounds: ["win"],
      points: { earned: 1, total: 1 },
      state: { vars: { answer: word, solved: 1 }, outcome: { result: "win" } },
    });
    expect(rowOf(won.body.state, 0)).toEqual(["exact", "exact", "exact", "exact", "exact"]);
    expect(db().prepare("SELECT source_key, delta, bucket, status FROM point_ledger").all()).toEqual([
      { source_key: `achieve:letter-loom:daily:${TODAY}:user000000000001`, delta: 1, bucket: "player", status: "confirmed" },
    ]);
    expect(db().prepare("SELECT player_points FROM users").get()).toEqual({ player_points: 1 });
    // Ended: nothing more is played, nothing is begun again, and asking shows the end.
    expect(await sato.press("a")).toMatchObject({ status: 409, body: { state: { outcome: { result: "win" } } } });
    expect((await ask("POST", { day: TODAY, input: { type: "input.restart" } }, { cookie: `__Host-mg_session=${"t".repeat(40)}`, origin: HERE })).status).toBe(
      409,
    );
    expect((await sato.get()).body.state).toMatchObject({ vars: { answer: word }, outcome: { result: "win" } });
    expect(db().prepare("SELECT status FROM daily_attempts").all()).toEqual([{ status: "win" }]);

    // Somebody else's play of the same day is their own, of the same word.
    const lark = await signedIn("user000000000002", "Lark", "u".repeat(40));
    expect((await lark.get()).body.state).toMatchObject({ vars: { answer: "", row: 0 }, outcome: null });
    expect((await lark.guess(word)).body.points).toEqual({ earned: 1, total: 1 });

    // The next day is another play, of another day's word.
    vi.setSystemTime(NOW + 86_400_000);
    const tomorrow = await sato.get();
    expect(tomorrow.body).toMatchObject({ day: "2026-12-09", number: 2, state: { vars: { answer: "", row: 0 }, outcome: null } });
    // A page still showing yesterday is told which day it is.
    expect(await sato.press("a")).toMatchObject({ status: 409, body: { day: "2026-12-09" } });
    expect((await sato.press("a", "2026-12-09")).status).toBe(200);
  });

  test("six guesses that are not the word end the day's play: the word is told, nothing is earned, and it is not begun again", async () => {
    const sato = await signedIn("user000000000001", "Sato_K", "t".repeat(40));
    const word = await secretOf(SECRET, game, levels, TODAY);
    const wrong = words.filter((other) => other !== word).slice(0, 6);
    let last: Answer | undefined;
    for (const guess of wrong) last = await sato.guess(guess);
    // The last guess is answered by the game with the word: there is nothing left to guess, and the play waits only
    // to have that read.
    expect(last!.body).toMatchObject({ state: { vars: { row: 6 }, outcome: null } });
    expect(last!.body.state.messages[0].text).toBe(`The word was ${word.toUpperCase()}.`);
    expect((await sato.press("a")).body).toMatchObject({ changed: false });
    last = await ask("POST", { day: TODAY, input: { type: "input.confirm" } }, { cookie: `__Host-mg_session=${"t".repeat(40)}`, origin: HERE });
    expect(last.body).toMatchObject({ state: { vars: { answer: word, row: 6 }, outcome: { result: "lose" } } });
    expect(last!.body.points).toBeUndefined();
    expect(await sato.press("a")).toMatchObject({ status: 409 });
    expect(db().prepare("SELECT status, inputs FROM daily_attempts").all()).toEqual([{ status: "lose", inputs: 37 }]);
    expect(db().prepare("SELECT COUNT(*) AS n FROM point_ledger").get()).toEqual({ n: 0 });
  });

  test("what is asked wrongly is told so, and only a page of this site plays for somebody", async () => {
    const sato = await signedIn("user000000000001", "Sato_K", "t".repeat(40));
    const cookie = { cookie: `__Host-mg_session=${"t".repeat(40)}` };
    const key = { day: TODAY, input: { type: "input.key", key: "a" } };
    expect((await ask("POST", key, { ...cookie, origin: "https://elsewhere.test" })).status).toBe(403);
    expect((await ask("POST", key, cookie)).status).toBe(403);
    expect((await ask("POST", { day: TODAY, input: { type: "tick" } }, { ...cookie, origin: HERE })).status).toBe(400);
    expect((await ask("POST", { day: TODAY }, { ...cookie, origin: HERE })).status).toBe(400);
    expect((await ask("POST", { day: TODAY, input: { type: "input.key", key: "a".repeat(2000) } }, { ...cookie, origin: HERE })).status).toBe(413);
    expect((await ask("DELETE", undefined, cookie)).status).toBe(404);
    expect((await sato.press("a")).status).toBe(200);
    // An account set aside plays nothing.
    db().prepare("UPDATE users SET blocked = 1").run();
    expect((await sato.press("b")).status).toBe(403);
  });
});

describe("a game whose day has a secret", () => {
  const doc = () => gameDoc("letter-loom") as Record<string, any>;
  test("the secret is a text of the game's own data, put in a variable that holds a text", () => {
    expect(() => loadGame({ ...doc(), daily: { secret: { var: "row", from: "words" } } })).toThrow(/not a text in `state`/);
    expect(() => loadGame({ ...doc(), daily: { secret: { var: "answer", from: "nothing" } } })).toThrow(/not a list of texts/);
    expect(() => loadGame({ ...doc(), daily: { levels: "each", secret: { var: "answer", from: "words" } } })).toThrow(/one level/);
    // Without one, a board of the day is still dealt from a seed.
    expect(() => loadGame({ ...doc(), daily: { level: 0 } })).toThrow(/random: 'fresh'/);
  });
});
