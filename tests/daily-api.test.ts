// Daily Hub API tests: GET /api/daily/status (checkmarks, milestone, streak) and POST /api/daily/<game>/clear.
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { handle, type Env } from "../share/api.ts";
import { streakOf } from "../share/daily-api.ts";
import { dailyPuzzles } from "../share/daily-puzzles.ts";
import { load } from "../share/replay.ts";
import { startLevel } from "../src/index.ts";
import { pack } from "../src/replay.ts";
import { solve } from "../src/solve.ts";
import { database } from "./sqlite.ts";

const NOW = Date.parse("2026-12-08T10:00:00Z");
const TODAY = "2026-12-08";
const YESTERDAY = "2026-12-07";
const SITE = "https://example.test";
const TOKEN = "d".repeat(40);

let db: ReturnType<typeof database>;
let env: Env;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  db = database();
  env = { SCORES: db, X_CLIENT_ID: "client-id", puzzles: dailyPuzzles };
  const at = new Date(NOW).toISOString();
  db.raw
    .prepare("INSERT INTO users (id, handle, handle_lower, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run("user000000000001", "Sato_K", "sato_k", "Sato", at, at);
  db.raw
    .prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
    .run(createHash("sha256").update(TOKEN).digest("hex"), "user000000000001", NOW / 1000 + 86_400, at);
});
afterEach(() => void vi.useRealTimers());

const ask = async (method: string, path: string, body?: unknown, opts: { signedIn?: boolean; origin?: string | null } = {}) => {
  const { signedIn = true, origin = SITE } = opts;
  const response = await handle(
    new Request(`${SITE}${path}`, {
      method,
      headers: {
        ...(signedIn ? { cookie: `__Host-mg_session=${TOKEN}` } : {}),
        ...(origin ? { origin } : {}),
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    env,
  );
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
};

describe("streakOf", () => {
  test("counts consecutive UTC days ending today or yesterday (morning grace window)", () => {
    expect(streakOf([], TODAY)).toBe(0);
    expect(streakOf(["2026-12-05"], TODAY)).toBe(0);
    expect(streakOf(["2026-12-06", "2026-12-07"], TODAY)).toBe(2);
    expect(streakOf(["2026-12-06", "2026-12-07", "2026-12-08"], TODAY)).toBe(3);
    // Duplicates on the same day count once; a gap breaks the streak.
    expect(streakOf(["2026-12-04", "2026-12-06", "2026-12-07", "2026-12-07", "2026-12-08"], TODAY)).toBe(3);
  });
});

describe("daily puzzle clear & status API", () => {
  test("verifies daily puzzle win, grants +1 pt once, and reflects it in GET /api/daily/status", async () => {
    const puzzle = load(dailyPuzzles["lantern-keeper"]!);
    const solved = solve(puzzle.game, startLevel(puzzle.game, puzzle.levels[0]!)).inputs;

    // Before clearing: status shows all false, streak 0.
    const before = await ask("GET", "/api/daily/status");
    expect(before.status).toBe(200);
    expect(before.body).toMatchObject({
      date: TODAY,
      signedIn: true,
      handle: "Sato_K",
      completed: { "letter-loom": false, "pebble-pop": false, "lantern-keeper": false, "mosaic-drop": false },
      milestones: { "grove-doubles": false },
      streak: 0,
      playerPoints: 0,
    });

    // Incomplete play is refused with 422.
    const incomplete = await ask("POST", "/api/daily/lantern-keeper/clear", { daily: TODAY, log: pack(solved.slice(0, -1)) });
    expect(incomplete.status).toBe(422);

    // Unauthenticated, cross-origin, and blocked users are refused.
    expect((await ask("POST", "/api/daily/lantern-keeper/clear", { daily: TODAY, log: pack(solved) }, { signedIn: false })).status).toBe(401);
    expect((await ask("POST", "/api/daily/lantern-keeper/clear", { daily: TODAY, log: pack(solved) }, { origin: "https://evil.test" })).status).toBe(403);

    // Valid win grants +1 pt once.
    const cleared = await ask("POST", "/api/daily/lantern-keeper/clear", { daily: TODAY, log: pack(solved) });
    expect(cleared.status).toBe(201);
    expect(cleared.body).toEqual({ cleared: true, daily: TODAY, points: { earned: 1, total: 1 } });

    // Re-submitting today's win earns 0 additional points.
    const again = await ask("POST", "/api/daily/lantern-keeper/clear", { daily: TODAY, log: pack(solved) });
    expect(again.body).toEqual({ cleared: true, daily: TODAY, points: { earned: 0, total: 1 } });

    // Status now shows lantern-keeper cleared, streak 1, playerPoints 1.
    const after = await ask("GET", "/api/daily/status");
    expect(after.body).toMatchObject({
      completed: { "lantern-keeper": true, "mosaic-drop": false },
      streak: 1,
      playerPoints: 1,
    });

    // Yesterday's puzzle win earns 0 points.
    const yesterdayLevel = puzzle.levels[puzzle.levels.length - 1]!;
    const yesterdaySolved = solve(puzzle.game, startLevel(puzzle.game, yesterdayLevel)).inputs;
    const past = await ask("POST", "/api/daily/lantern-keeper/clear", { daily: YESTERDAY, log: pack(yesterdaySolved) });
    expect(past.status).toBe(201);
    expect(past.body).toEqual({ cleared: true, daily: YESTERDAY, points: { earned: 0, total: 1 } });
  });

  test("unauthenticated GET /api/daily/status returns guest defaults cleanly", async () => {
    const guest = await ask("GET", "/api/daily/status", undefined, { signedIn: false });
    expect(guest.status).toBe(200);
    expect(guest.body).toMatchObject({
      date: TODAY,
      signedIn: false,
      signIn: true,
      streak: 0,
      playerPoints: 0,
    });
  });
});
