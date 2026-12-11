// The site's lists of works people made, and what the keepers choose and set (PLAY_MAKE_SHARE_PLAN.md, Phase 3).
//
// A work is on a list when its maker shows it, it is not kept off or much reported, its maker is not set aside, and
// either a keeper picked it or listing by points lets it in. Listing by points is off until a keeper turns it on.
import { shownHandle } from "./auth.ts";
import { isAdmin, json, refused, type Env } from "./api.ts";
import type { Database } from "./leaderboard.ts";
import { COLUMNS, workOf, type Row } from "./maker.ts";
import { NOT_MUCH_REPORTED, REPORTS_THAT_HIDE } from "./moderation.ts";

export const KINDS = ["novel", "rpg", "game"] as const;
export const LIST_SHOWN = 60;
export const CHOICE_SHOWN = 300;
/** The least points listing by points asks, until a keeper says another number. */
export const MIN_POINTS_AT_FIRST = 10;
export const BY_POINTS = ["off", "auto", "approve"] as const;

/**
 * What the keepers set. `listByPoints`: `off` (picks alone), `auto` (a work with enough points is listed by itself),
 * `approve` (a work with enough points is put before the keepers, and listed when one of them picks it).
 */
export type Settings = { listByPoints: (typeof BY_POINTS)[number]; minPoints: number };

export async function settingsOf(db: Database): Promise<Settings> {
  const rows = await db.prepare("SELECT name, value FROM site_settings").all<{ name: string; value: string }>();
  const kept = new Map(rows.results.map((row) => [row.name, row.value]));
  const by = BY_POINTS.find((one) => one === kept.get("listByPoints")) ?? "off";
  const least = Number(kept.get("minPoints"));
  return { listByPoints: by, minPoints: Number.isInteger(least) && least >= 1 ? least : MIN_POINTS_AT_FIRST };
}

/** How long after an update a work cannot be picked: the time its new documents take to be read everywhere. */
export const SETTLES_IN = 60_000;

type Listed = Row & { points: number; hidden: number; picked_at: string | null; handle: string; blocked?: number; reported?: number; repick?: number };
const ORDER = "(s.picked_at IS NULL) ASC, s.picked_at DESC, s.points DESC, s.published_at DESC, s.game_id ASC";

/**
 * The works on the site's lists, the keepers' picks first: of one kind, or of every kind. `all` (the keeper's look)
 * has those kept off and much reported too.
 */
export async function listed(db: Database, options: { kind?: string; all?: boolean; limit?: number } = {}): Promise<Record<string, unknown>[]> {
  const settings = await settingsOf(db);
  const rows = await db
    .prepare(
      `SELECT ${COLUMNS}, s.points, s.hidden, s.picked_at, u.handle FROM game_stats s JOIN users u ON u.id = s.owner_id
         WHERE s.shown = 1 AND u.blocked = 0 AND (s.picked_at IS NOT NULL OR (? = 1 AND s.points >= ? AND s.repick = 0))
           AND ((s.hidden = 0 AND ${NOT_MUCH_REPORTED}) OR ? = 1) AND (? = '' OR COALESCE(s.kind, 'game') = ?)
         ORDER BY ${ORDER} LIMIT ?`,
    )
    .bind(
      settings.listByPoints === "auto" ? 1 : 0,
      settings.minPoints,
      options.all ? 1 : 0,
      options.kind ?? "",
      options.kind ?? "",
      options.limit ?? LIST_SHOWN,
    )
    .all<Listed>();
  return rows.results.map((row) => ({
    ...workOf(row, shownHandle(row.handle)),
    points: row.points,
    picked: row.picked_at !== null,
    ...(options.all ? { hidden: row.hidden === 1 } : {}),
  }));
}

const since = (days: number): string => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

/** The way people took in the last so many days: opened, ended, liked, shared on, left to make one's own. */
async function countsOf(db: Database, days: number): Promise<Record<string, number>> {
  const from = since(days);
  const rows = await db.prepare("SELECT what, SUM(n) AS n FROM path_counts WHERE day >= ? GROUP BY what").bind(from).all<{ what: string; n: number }>();
  const by = new Map(rows.results.map((row) => [row.what, row.n]));
  const likes = (await db.prepare("SELECT COUNT(*) AS n FROM likes WHERE created_at >= ?").bind(from).first<{ n: number }>())?.n ?? 0;
  return { open: by.get("open") ?? 0, end: by.get("end") ?? 0, like: likes, share: by.get("share") ?? 0, make: by.get("make") ?? 0 };
}

/**
 * `GET /api/lists/<kind>` (anybody: the works of a kind that are on the site's lists), and the keepers' own:
 * `GET /api/admin/works` (every work its maker shows, to choose from, with what is set),
 * `POST /api/admin/works/<id>/picked { picked }`, `GET|POST /api/admin/settings`, `GET /api/admin/counts`.
 */
export async function lists(request: Request, env: Env, parts: string[]): Promise<Response> {
  const db = env.SCORES;
  const method = request.method;
  if (parts[0] === "lists" && parts.length === 2 && method === "GET") {
    if (!KINDS.some((kind) => kind === parts[1])) return refused(404, `there is a list of each of: ${KINDS.join(", ")}`);
    // A site with nowhere to keep one has empty lists.
    return json({ kind: parts[1], works: db ? await listed(db, { kind: parts[1]! }) : [] });
  }
  if (parts[0] !== "admin") return refused(404, "no such thing here");
  if (!isAdmin(request, env)) return refused(403, "not allowed");
  if (!db) return refused(503, "the lists are not set up on this site yet");

  if (parts[1] === "works" && parts.length === 2 && method === "GET") {
    const settings = await settingsOf(db);
    // Those not picked yet and those picked are asked for apart, each to its own number: however many were picked,
    // a work newly shown is still there to be chosen.
    const of = async (picked: boolean): Promise<Listed[]> =>
      (
        await db
          .prepare(
            `SELECT ${COLUMNS}, s.points, s.hidden, s.picked_at, s.repick, u.handle, u.blocked,
                    (SELECT COUNT(*) FROM reports r WHERE r.target_type = 'game' AND r.target_id = s.game_id AND r.status = 'open') AS reported
               FROM game_stats s JOIN users u ON u.id = s.owner_id WHERE s.shown = 1 AND s.picked_at IS ${picked ? "NOT NULL" : "NULL"}
               ORDER BY ${picked ? "s.picked_at DESC" : "s.repick DESC, s.points DESC, s.published_at DESC"}, s.game_id ASC LIMIT ?`,
          )
          .bind(CHOICE_SHOWN)
          .all<Listed>()
      ).results;
    const rows = { results: [...(await of(false)), ...(await of(true))] };
    const on = new Set((await listed(db, { limit: CHOICE_SHOWN * 2 })).map((work) => work.id));
    return json({
      settings,
      works: rows.results.map((row) => ({
        ...workOf(row, shownHandle(row.handle)),
        points: row.points,
        picked: row.picked_at !== null,
        // Picked once, and updated by its maker since: it waits to be looked at again.
        repick: row.repick === 1,
        hidden: row.hidden === 1,
        reported: row.reported ?? 0,
        // So many open reports that it is off every list until a keeper has looked.
        muchReported: (row.reported ?? 0) >= REPORTS_THAT_HIDE,
        blocked: row.blocked === 1,
        // Whether it is on the site's lists as things are set now.
        listed: on.has(row.game_id),
      })),
    });
  }

  if (parts[1] === "works" && parts.length === 4 && parts[3] === "picked" && method === "POST") {
    const said = (await request.json().catch(() => null)) as { picked?: unknown; seen?: unknown } | null;
    const picked = said?.picked;
    // What the keeper looked at: when the work was last written, as the list they chose from said. A work updated
    // since is not picked by it — nobody saw what it is now.
    const seen = typeof said?.seen === "string" ? said.seen : "";
    if (typeof picked !== "boolean") return refused(400, '"picked" says whether the work is chosen for the lists: true or false', { field: "picked" });
    // Only a work its maker shows can be chosen: nothing is on a list its maker did not ask for.
    const changed = picked
      ? await db
          .prepare(
            `UPDATE game_stats SET picked_at = COALESCE(picked_at, ?), repick = 0
               WHERE game_id = ? AND shown = 1 AND (? = '' OR COALESCE(updated_at, published_at) = ?)
                 AND (updated_at IS NULL OR updated_at <= ?) RETURNING game_id`,
          )
          // (A work updated within the last minute is not picked yet: its new documents may not have reached the
          // place the keeper read it from, and what they looked at may be what it was.)
          .bind(new Date().toISOString(), parts[2], seen, seen, new Date(Date.now() - SETTLES_IN).toISOString())
          .first()
      : await db.prepare("UPDATE game_stats SET picked_at = NULL WHERE game_id = ? RETURNING game_id").bind(parts[2]).first();
    if (changed) return json({ ok: true, picked });
    const there = picked ? await db.prepare("SELECT game_id FROM game_stats WHERE game_id = ? AND shown = 1").bind(parts[2]).first() : null;
    return there
      ? refused(409, "its maker updated this work since the list was read, or a moment ago: look at it again in a minute", { updated: true })
      : refused(404, "no such work is shown by its maker");
  }

  if (parts[1] === "settings" && parts.length === 2 && method === "GET") return json(await settingsOf(db));
  if (parts[1] === "settings" && parts.length === 2 && method === "POST") {
    const said = ((await request.json().catch(() => null)) ?? {}) as { listByPoints?: unknown; minPoints?: unknown };
    const set: [string, string][] = [];
    if (said.listByPoints !== undefined) {
      if (!BY_POINTS.some((one) => one === said.listByPoints))
        return refused(400, `"listByPoints" is one of: ${BY_POINTS.join(", ")}`, { field: "listByPoints" });
      set.push(["listByPoints", String(said.listByPoints)]);
    }
    if (said.minPoints !== undefined) {
      if (typeof said.minPoints !== "number" || !Number.isInteger(said.minPoints) || said.minPoints < 1 || said.minPoints > 100_000)
        return refused(400, '"minPoints" is a whole number, 1 or more', { field: "minPoints" });
      set.push(["minPoints", String(said.minPoints)]);
    }
    if (set.length === 0) return refused(400, 'say what to set: "listByPoints", "minPoints"');
    const at = new Date().toISOString();
    for (const [name, value] of set)
      await db
        .prepare(
          "INSERT INTO site_settings (name, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        )
        .bind(name, value, at)
        .run();
    return json(await settingsOf(db));
  }

  if (parts[1] === "counts" && parts.length === 2 && method === "GET") {
    const from = since(30);
    const works = await db
      .prepare(
        `SELECT c.game_id, s.title,
                SUM(CASE WHEN c.what = 'open' THEN c.n ELSE 0 END) AS opened, SUM(CASE WHEN c.what = 'end' THEN c.n ELSE 0 END) AS ended,
                SUM(CASE WHEN c.what = 'share' THEN c.n ELSE 0 END) AS shared, SUM(CASE WHEN c.what = 'make' THEN c.n ELSE 0 END) AS made
           FROM path_counts c LEFT JOIN game_stats s ON s.game_id = c.game_id WHERE c.day >= ?
           GROUP BY c.game_id, s.title ORDER BY opened DESC, c.game_id ASC LIMIT 20`,
      )
      .bind(from)
      .all<{ game_id: string; title: string | null; opened: number; ended: number; shared: number; made: number }>();
    return json({
      week: await countsOf(db, 7),
      month: await countsOf(db, 30),
      works: works.results.map((row) => ({
        id: row.game_id,
        title: row.title,
        path: `/p/${row.game_id}`,
        open: row.opened,
        end: row.ended,
        share: row.shared,
        make: row.made,
      })),
    });
  }
  return refused(404, "no such thing here");
}
