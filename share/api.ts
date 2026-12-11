// The service behind sharing: a game somebody made is kept under an address nobody can guess, played from that
// address only, and taken down by its maker or after a report. There is no list of games to browse.
//
// This is plain request-and-response code with no Cloudflare in it: `handle` takes a Request and what to keep things
// in, so the tests run it with a Map and the site runs it as a Pages Function (functions/). What it keeps is JSON; a
// game is data, and the page that plays it checks it again — nothing here needs to trust what it stores.
import { judge } from "../src/judge.ts";
import { auth, fromHere, handleOf, keeperOf, userOf, type Member } from "./auth.ts";
import { coverKept, coverOf, deleteGameAssets, promoteAssets, referencedAssets, serveAsset, serveCover, signAssetUrls, type Bucket } from "./assets.ts";
import { community, forget, shelf } from "./community.ts";
import { lists } from "./lists.ts";
import { isPicked, maker, replaced, stand, unreplaced } from "./maker.ts";
import { dailyClear, dailyStatus } from "./daily-api.ts";
import { held } from "./held.ts";
import { moderation, resolved } from "./moderation.ts";
import { redeem } from "./redeem.ts";
import { boards, namedPlayer, playerOf, type Database } from "./leaderboard.ts";
import type { Bundle } from "./replay.ts";

/** The part of a Cloudflare KV namespace this needs. */
export type Store = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
  list(options: { prefix: string; limit?: number }): Promise<{ keys: { name: string }[] }>;
};
/**
 * `SCORES` is the database the boards of scores are kept in (share/leaderboard.ts), and `ranked` the games they are
 * kept of, by id: without either, the site has no boards and everything else works as before.
 */
export type Env = {
  GAMES?: Store;
  /** A keeper's word on a site with no signing in (a machine of one's own, the tests): sent as a bearer token. */
  ADMIN_TOKEN?: string;
  /** Who the keepers are where people sign in: the numbers X gives their accounts, with commas between (share/auth.ts). */
  ADMIN_X_IDS?: string;
  /**
   * Whether this request is a keeper's by who is signed in. Set by `handle` alone, from the cookie it checked;
   * nothing a request carries sets it.
   */
  keeper?: boolean;
  SCORES?: Database;
  ranked?: Record<string, Bundle>;
  /** The games whose day the site holds itself (share/held.ts), and the secret their days' secrets are chosen with. */
  held?: Record<string, Bundle>;
  /** Daily puzzles verified for today's point without a score leaderboard (share/daily-puzzles.ts). */
  puzzles?: Record<string, Bundle>;
  DAILY_SECRET?: string;
  /** What creator points can be asked to be turned into (share/redeem.ts): a JSON list of { id, label, points }. Nothing without. */
  REDEEM_REWARDS?: string;
  ASSETS_BUCKET?: Bucket;
  ASSET_SECRET?: string;
  /** The app this site is to X (share/auth.ts): its id, and its secret where it was registered with one. */
  X_CLIENT_ID?: string;
  /** "1": a site with no signing in shares for anybody, under a name and a key (`sharesOpenly`). Not set where people come. */
  SHARE_WITHOUT_SIGN_IN?: string;
  X_CLIENT_SECRET?: string;
  /** How another site is asked (X, when somebody signs in). A test gives its own; the site uses `fetch`. */
  outside?: (input: string, init?: RequestInit) => Promise<Response>;
  /**
   * Whom the site's own MCP server is sharing for: somebody an assistant signed in (share/oauth.ts). Set by
   * share/mcp.ts alone, from a token it has checked; nothing a request carries sets it.
   */
  asUser?: Member;
};

/**
 * Whether sharing a game and posting a score need somebody signed in: wherever the site has signing in.
 */
export const signInNeeded = (env: Env): boolean => Boolean(env.SCORES && env.X_CLIENT_ID);
/**
 * Whether a game is shared here for somebody not signed in, under a name and a key: only on a site that has no
 * signing in and says so itself (`SHARE_WITHOUT_SIGN_IN`: a machine of one's own, a test). A site with no signing in
 * that does not say so shares nothing: nobody puts anything here without it being known whose it is.
 */
export const sharesOpenly = (env: Env): boolean => !signInNeeded(env) && env.SHARE_WITHOUT_SIGN_IN === "1";
/** Whether a game can be shared here at all: by somebody signed in, or openly. */
export const shares = (env: Env): boolean => signInNeeded(env) || sharesOpenly(env);

/** What is kept of a shared game. */
export type Shared = {
  id: string;
  game: unknown;
  levels: unknown[];
  title: string;
  /** The name its maker chose: said by them, checked by nobody. */
  author?: string;
  /** The shared game this was made from. */
  from?: { id: string; title: string; author?: string };
  /** Promoted R2 image asset IDs owned by this shared game. */
  assets?: string[];
  /**
   * Pictures its last update left: kept until the update after, since a page that read the work a moment before
   * (a copy of its documents not yet replaced everywhere, addresses signed for an hour) still asks for them.
   */
  dropped?: string[];
  /** The one of them that stands for the game on a card and in a list. */
  cover?: string;
  created: string;
  /** When its documents were last replaced by its maker (an update: the same address). */
  updated?: string;
  /** Whose it is: the hash of their key. Never sent to a page. */
  owner: string;
};
type Owner = { name?: string; games: string[] };

/** A game and its levels are at most this long when written down. */
export const MOST_BYTES = 300_000;
export const MOST_LEVELS = 64;
/** From one address in one day. */
export const MOST_SHARED_A_DAY = 30;
export const MOST_REPORTS_A_DAY = 10;
export const MOST_REASON = 500;
/** Names nobody may take: ours, and those a game could borrow trust from. */
const KEPT_NAMES = [
  "mulmogames",
  "mulmogamescript",
  "mulmo",
  "admin",
  "official",
  "staff",
  "openai",
  "chatgpt",
  "anthropic",
  "claude",
  "google",
  "nintendo",
  "sony",
];

export const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex" },
  });
export const refused = (status: number, error: string, more: Record<string, unknown> = {}): Response => json({ error, ...more }, status);

const LETTERS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
/** Letters drawn from the machine's own randomness: an address, or a key, that cannot be guessed. */
export function drawn(length: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length * 2));
  let text = "";
  // Bytes that would favour some letters are passed over.
  for (const byte of bytes) if (byte < 248 && text.length < length) text += LETTERS[byte % 62];
  return text.length === length ? text : drawn(length);
}
export async function hashed(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** A name as it is compared: 'Ｓａｔｏ' and 'sato' are one name. */
export const plain = (name: string): string =>
  name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
/** What is wrong with a name, or nothing. */
export function nameProblem(name: string): string | undefined {
  const tidy = name.normalize("NFKC").trim();
  if (tidy.length < 2 || tidy.length > 24) return "a name is 2 to 24 characters";
  if (!/^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u.test(tidy)) return "a name is letters and digits, with spaces, - and _ between them";
  if (KEPT_NAMES.some((kept) => plain(tidy).includes(kept))) return "that name is kept: choose another";
  return undefined;
}

/** How often one address has done something today. The address itself is not kept: its hash is, for two days. */
export async function countedToday(store: Store, request: Request, what: string): Promise<number> {
  const day = new Date().toISOString().slice(0, 10);
  const key = `l:${what}:${day}:${(await hashed(`${day}:${request.headers.get("cf-connecting-ip") ?? "local"}`)).slice(0, 24)}`;
  const count = Number((await store.get(key)) ?? 0) + 1;
  await store.put(key, String(count), { expirationTtl: 172_800 });
  return count;
}

export const keyOf = (request: Request): string | undefined => /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
export const titleOf = (game: unknown): string => {
  const title = (game as { title?: unknown } | null)?.title;
  return typeof title === "string" && title.trim() ? title.trim().slice(0, 80) : "A game";
};

/** `{ game, levels }` out of what was sent, or what is wrong with it. */
function bundleOf(body: unknown): { game: Record<string, unknown>; levels: unknown[] } | string {
  const { game, levels } = (body ?? {}) as { game?: unknown; levels?: unknown };
  if (typeof game !== "object" || game === null || Array.isArray(game)) return 'expected { "game": { … }, "levels": [ { … } ] }: there is no game';
  if (!Array.isArray(levels) || levels.length === 0) return 'expected { "game": { … }, "levels": [ { … } ] }: a game needs at least one level';
  if (levels.length > MOST_LEVELS) return `a shared game has at most ${MOST_LEVELS} levels`;
  return { game: game as Record<string, unknown>, levels };
}

/** What the page that plays a game is given: everything kept but whose it is. */
/**
 * A shared game with its maker and its address as they are now. One shared with a key is as it was kept, at /p/<id>.
 * One shared by somebody signed in is theirs under the handle they have today, at /games/<handle>/<id> — and while
 * they have none (it went to another account, and they have not signed in since) it names nobody, at /p/<id>: the
 * handle it was shared under is somebody else's now.
 */
export async function asNow(env: Env, shared: Shared): Promise<Shared & { path: string }> {
  if (!shared.owner.startsWith("u:")) return { ...shared, path: `/p/${shared.id}` };
  const handle = await handleOf(env.SCORES, shared.owner.slice(2));
  const rest = Object.fromEntries(Object.entries(shared).filter(([name]) => name !== "author")) as Omit<Shared, "author">;
  return handle ? { ...rest, author: `@${handle}`, path: `/games/${handle}/${shared.id}` } : { ...rest, path: `/p/${shared.id}` };
}

const shown = (shared: Shared): Omit<Shared, "owner"> =>
  Object.fromEntries(Object.entries(shared).filter(([name]) => name !== "owner")) as Omit<Shared, "owner">;

async function read(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.length > MOST_BYTES) throw new RangeError(`a game and its levels are at most ${MOST_BYTES} characters when written down; this is ${text.length}`);
  return JSON.parse(text);
}

/**
 * Checks a game the way a model is to be told: it loads, its levels start, it can be played without a rule failing.
 * `light` only loads and starts — for where time is short.
 */
export function check(body: unknown, light = false): { ok: boolean; problems: string[]; won?: boolean } {
  const bundle = bundleOf(body);
  if (typeof bundle === "string") return { ok: false, problems: [bundle] };
  const verdict = judge(bundle.game, bundle.levels, light ? { steps: 20, maxStates: 0 } : { steps: 200, maxStates: 1500 });
  return { ok: verdict.passed, problems: verdict.problems, won: verdict.won };
}

const written = (part: string): string => {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
};

/** Answers one request under /api/. */
export async function handle(request: Request, given: Env): Promise<Response> {
  // Whether a keeper asks is found out once, here: whatever was handed in under that name counts for nothing.
  const env: Env = { ...given, keeper: await keeperOf(request, given).catch(() => false) };
  const url = new URL(request.url);
  const parts = url.pathname
    .replace(/^\/api\/?/, "")
    .split("/")
    .filter(Boolean);
  const method = request.method;
  try {
    if (parts[0] === "check" && method === "POST") return json(check(await read(request)));
    if (parts[0] === "assets" && method === "GET") return await serveAsset(request, env.ASSETS_BUCKET, env.ASSET_SECRET, parts);
    if (parts[0] === "scores" || parts[0] === "runs" || parts[0] === "players") return await boards(request, env, parts);
    if (parts[0] === "auth") return await auth(request, env, parts);
    if (parts[0] === "daily" && parts[1] === "status" && parts.length === 2 && method === "GET") return await dailyStatus(request, env);
    if (parts[0] === "daily" && parts.length === 3 && parts[2] === "clear" && method === "POST") return await dailyClear(request, env, parts[1]!);
    if (parts[0] === "daily") return await held(request, env, parts);
    if (parts[0] === "community" && parts[1] === "games") return await shelf(request, env, parts);
    if (parts[0] === "lists" || (parts[0] === "admin" && ["works", "settings", "counts"].includes(parts[1] ?? ""))) return await lists(request, env, parts);
    if (parts[0] === "points" || parts[0] === "redemptions" || (parts[0] === "admin" && parts[1] === "redemptions")) return await redeem(request, env, parts);
    if ((parts[0] === "reports" && parts.length === 1 && method === "POST") || parts[0] === "admin") return await moderation(request, env, parts);
    const store = env.GAMES;
    if (!store) return refused(503, "sharing is not set up on this site yet");

    if (parts[0] === "games" && parts.length === 1 && method === "POST") return await share(request, store, env);
    if (parts[0] === "games" && parts.length === 2 && method === "GET") {
      const kept = await store.get(`g:${parts[1]}`);
      if (!kept) return refused(404, "there is no game at this address: it was never made, or it has been taken down");
      const shared = JSON.parse(kept) as Shared;
      const assetUrls =
        shared.assets && shared.assets.length > 0 && env.ASSET_SECRET
          ? await signAssetUrls(url.origin, env.ASSET_SECRET, `g/${shared.id}`, shared.assets)
          : undefined;
      // A game of somebody signed in is theirs under the handle they have now, at the address that says so.
      return json({ ...shown(await asNow(env, shared)), ...(assetUrls ? { assets: assetUrls } : {}) });
    }
    if (parts[0] === "games" && parts.length === 3 && parts[2] === "cover" && method === "GET") {
      const kept = await store.get(`g:${parts[1]}`);
      return await serveCover(env.ASSETS_BUCKET, parts[1]!, kept ? coverKept(JSON.parse(kept) as Shared) : undefined);
    }
    if (parts[0] === "games" && parts.length === 2 && method === "DELETE") return await takeDown(request, store, env, parts[1]!);
    if (parts[0] === "games" && parts.length === 3 && parts[2] === "report" && method === "POST") return await report(request, store, parts[1]!);
    if (parts[0] === "makers" || parts[0] === "me" || (parts[0] === "games" && parts.length === 3 && parts[2] === "shown"))
      return await maker(request, env, store, parts);
    if (parts[0] === "games" && parts.length >= 3 && ["like", "comments", "played", "seen"].includes(parts[2]!))
      return await community(request, env, store, parts);
    if (parts[0] === "owner" && method === "GET") return await mine(request, store, env);
    if (parts[0] === "reports" && method === "GET") return await reports(request, store, env);
    if (parts[0] === "reports" && parts.length === 2 && method === "DELETE") {
      if (!isAdmin(request, env)) return refused(403, "not allowed");
      // A report's key has a colon in it, which a browser may send written out (%3A).
      await store.delete(`r:${written(parts[1]!)}`);
      return json({ ok: true });
    }
    return refused(404, "no such thing here");
  } catch (error) {
    if (error instanceof SyntaxError) return refused(400, "that is not JSON");
    if (error instanceof RangeError) return refused(413, error.message);
    return refused(500, "something went wrong here");
  }
}

/** Whether two texts are the same, taking as long whichever character differs. */
function same(one: string, other: string): boolean {
  let differs = one.length ^ other.length;
  for (let at = 0; at < one.length; at++) differs |= one.charCodeAt(at) ^ other.charCodeAt(at % Math.max(1, other.length));
  return differs === 0;
}
/** Whether a request is a keeper's: somebody signed in who is one (`Env.keeper`), or whoever holds the site's token. */
export const isAdmin = (request: Request, env: Env): boolean =>
  env.keeper === true || (Boolean(env.ADMIN_TOKEN) && same(keyOf(request) ?? "", env.ADMIN_TOKEN!));

async function share(request: Request, store: Store, env: Env): Promise<Response> {
  const body = (await read(request)) as { name?: unknown; from?: unknown; cover?: unknown; update?: unknown; unlist?: unknown };
  const bundle = bundleOf(body);
  if (typeof bundle === "string") return refused(400, bundle);
  // A game that does not load is not kept: the address would only show its problems.
  const checked = check(bundle, true);
  if (!checked.ok) return refused(422, "the game does not load or cannot be played", { problems: checked.problems });
  const cover = coverOf(bundle.game, bundle.levels, body.cover);
  if ("problem" in cover) return refused(400, cover.problem, { field: "cover" });
  if ((await countedToday(store, request, "share")) > MOST_SHARED_A_DAY)
    return refused(429, `at most ${MOST_SHARED_A_DAY} games a day are shared from one place: try tomorrow`);

  // Whose it is: whoever is signed in (a page of this site, by its cookie), or the key they hold, or a new key for
  // somebody sharing for the first time. A key that is sent says who it is whatever the cookie.
  // (Or whoever an assistant was signed in for: the MCP server says who, and no key is asked or told.)
  const given = env.asUser ? undefined : keyOf(request);
  const user = env.asUser ?? (given ? null : await userOf(request, env));
  if (user && !env.asUser && !fromHere(request)) return refused(403, "not from this site");
  if (user?.blocked) return refused(403, "this account cannot share games here");
  if (!user && signInNeeded(env)) return refused(401, "sign in with X to share a game", { signIn: true });
  if (!user && !sharesOpenly(env))
    return refused(403, "sharing is not open on this site yet: it needs signing in, which is not set up here", { sharing: false });
  const key = given ?? drawn(32);
  const ownerId = user ? `u:${user.id}` : await hashed(key);
  const kept = await store.get(`o:${ownerId}`);
  // A key first held for a score on the boards is the same person's here, under the same name.
  const player = given && !kept ? await playerOf(env.SCORES, ownerId) : null;
  if (given && !kept && !player) return refused(403, "that key is not known here");
  const owner: Owner = kept ? (JSON.parse(kept) as Owner) : { games: [] };
  // Somebody signed in is known by their handle, as it is now: no name is chosen, and none that can be chosen
  // begins with "@".
  // (Somebody whose handle went to another account, until they sign in again, shares as nobody in particular.)
  if (user) {
    if (user.handle) owner.name = `@${user.handle}`;
    else delete owner.name;
  }
  if (player && !owner.name) {
    const taken = await store.get(`n:${plain(player.name)}`);
    if (!taken || taken === ownerId) {
      await store.put(`n:${plain(player.name)}`, ownerId);
      owner.name = player.name;
    }
  }

  // A name is chosen once, and is theirs alone from then on.
  if (!owner.name && typeof body.name === "string" && body.name.trim()) {
    const name = body.name.normalize("NFKC").trim();
    const problem = nameProblem(name);
    if (problem) return refused(400, problem, { field: "name" });
    const taken = await store.get(`n:${plain(name)}`);
    // A name somebody's scores stand under is theirs here too.
    const scored = await namedPlayer(env.SCORES, plain(name));
    if ((taken && taken !== ownerId) || (scored && scored !== ownerId))
      return refused(409, "somebody already has that name: choose another", { field: "name" });
    await store.put(`n:${plain(name)}`, ownerId);
    owner.name = name;
  }

  // An update: the work at an address already theirs gets these documents, and keeps its address, its likes and
  // what was said of it. One a keeper picked comes off the site's lists until a keeper has looked at it again —
  // which its maker must have been told (`unlist`).
  let old: Shared | undefined;
  if (body.update !== undefined) {
    const there = typeof body.update === "string" ? await store.get(`g:${body.update}`) : null;
    if (!there) return refused(404, "there is no work at that id to update", { field: "update" });
    old = JSON.parse(there) as Shared;
    if (old.owner !== ownerId) return refused(403, "only whoever shared a work can update it", { field: "update" });
    if (env.SCORES && body.unlist !== true && (await isPicked(env.SCORES, old.id)))
      return refused(
        409,
        "this work is on the site's lists, chosen by the keepers as it is now: updated, it comes off them until a keeper has looked at it again (its address, likes and comments stay). To go on, send `unlist: true`",
        { picked: true },
      );
  }

  let from: Shared["from"] = old?.from;
  if (!old && typeof body.from === "string") {
    const source = await store.get(`g:${body.from}`);
    if (source) {
      const parent = JSON.parse(source) as Shared;
      from = { id: parent.id, title: parent.title, ...(parent.author ? { author: parent.author } : {}) };
    }
  }

  const id = old?.id ?? drawn(12);
  // (A cover its maker named is kept though nothing in the game shows it: a picture made for the card.)
  const refs = [...new Set([...referencedAssets(bundle.game, bundle.levels), ...(cover.id ? [cover.id] : [])])];
  let promoted: string[] = [];
  if (refs.length > 0) {
    if (!env.ASSETS_BUCKET) return refused(503, "image assets are not set up on this site yet");
    const result = await promoteAssets(env.ASSETS_BUCKET, id, refs, old?.id, from?.id);
    if (typeof result === "string") return refused(422, result);
    promoted = result;
  }
  const now = new Date().toISOString();
  // What this update leaves of the pictures the work had.
  const left = (old?.assets ?? []).filter((asset) => !promoted.includes(asset));
  const shared: Shared = {
    id,
    game: bundle.game,
    levels: bundle.levels,
    title: titleOf(bundle.game),
    ...(owner.name ? { author: owner.name } : {}),
    ...(from ? { from } : {}),
    ...(promoted.length > 0 ? { assets: promoted } : {}),
    ...(cover.id && promoted.includes(cover.id) ? { cover: cover.id } : {}),
    created: old?.created ?? now,
    ...(old ? { updated: now } : {}),
    ...(left.length > 0 ? { dropped: left } : {}),
    owner: ownerId,
  };
  // (Its pick is taken away before its new documents are kept, and nothing is kept if that could not be written.)
  let unlisted = false;
  if (old && env.SCORES) {
    unlisted = await isPicked(env.SCORES, id).catch(() => true);
    const written = await replaced(env.SCORES, shared, now).then(
      () => true,
      () => false,
    );
    if (!written) return refused(503, "the work could not be updated just now: try again");
  }
  const saved = await store.put(`g:${id}`, JSON.stringify(shared)).then(
    () => true,
    () => false,
  );
  if (!saved) {
    // Nothing was replaced: what was written down of the update is taken back.
    if (old && env.SCORES) await unreplaced(env.SCORES, old).catch(() => undefined);
    return refused(503, `the work could not be ${old ? "updated" : "shared"} just now: try again`);
  }
  // (And again now that they are: a pick made while they were being written was of what the work was.)
  if (old && env.SCORES) await replaced(env.SCORES, shared, now, true).catch(() => undefined);
  if (!old) owner.games = [...owner.games, id].slice(-500);
  await store.put(`o:${ownerId}`, JSON.stringify(owner));
  // Pictures the update before this one left are kept no longer (unless this one took them up again).
  const gone = (old?.dropped ?? []).filter((asset) => !promoted.includes(asset));
  if (env.ASSETS_BUCKET && gone.length > 0) await deleteGameAssets(env.ASSETS_BUCKET, id, gone).catch(() => undefined);
  // What a list says of it is written down now; it is on its maker's page from now, and on none of the site's lists.
  if (!old) await stand(env.SCORES, shared).catch(() => undefined);
  const assetUrls =
    promoted.length > 0 && env.ASSET_SECRET ? await signAssetUrls(new URL(request.url).origin, env.ASSET_SECRET, `g/${id}`, promoted) : undefined;
  // The key is told once, when it is made: whoever holds it owns what was shared with it.
  return json(
    {
      id,
      path: user?.handle ? `/games/${user.handle}/${id}` : `/p/${id}`,
      title: shared.title,
      ...(owner.name ? { author: owner.name } : {}),
      ...(assetUrls ? { assets: assetUrls } : {}),
      ...(shared.cover ? { cover: `/api/games/${id}/cover` } : {}),
      // Somebody signed in needs no key: what they share is theirs by who they are.
      ...(given || user ? {} : { key }),
      ...(old ? { updated: true, unlisted } : {}),
    },
    old ? 200 : 201,
  );
}

async function takeDown(request: Request, store: Store, env: Env, id: string): Promise<Response> {
  const kept = await store.get(`g:${id}`);
  if (!kept) return refused(404, "there is no game at this address");
  const shared = JSON.parse(kept) as Shared;
  const key = keyOf(request);
  const user = key === undefined && fromHere(request) ? await userOf(request, env) : null;
  const theirs = key !== undefined ? (await hashed(key)) === shared.owner : user !== null && shared.owner === `u:${user.id}`;
  if (!theirs && !isAdmin(request, env)) return refused(403, "only whoever shared a game can take it down");
  await store.delete(`g:${id}`);
  if (env.ASSETS_BUCKET) await deleteGameAssets(env.ASSETS_BUCKET, id, [...(shared.assets ?? []), ...(shared.dropped ?? [])]);
  const owner = await store.get(`o:${shared.owner}`);
  if (owner) {
    const record = JSON.parse(owner) as Owner;
    await store.put(`o:${shared.owner}`, JSON.stringify({ ...record, games: record.games.filter((other) => other !== id) }));
  }
  // What was said about it goes with it.
  for (const { name } of (await store.list({ prefix: `r:${id}:` })).keys) await store.delete(name);
  // What it had earned its maker and not yet been let spend goes with it.
  await forget(env.SCORES, shared);
  // Whatever was reported of it has been dealt with.
  await resolved(env.SCORES, "game", id);
  return json({ ok: true });
}

async function report(request: Request, store: Store, id: string): Promise<Response> {
  if (!(await store.get(`g:${id}`))) return refused(404, "there is no game at this address");
  const { reason } = (await read(request)) as { reason?: unknown };
  if (typeof reason !== "string" || !reason.trim()) return refused(400, "say what is wrong with it", { field: "reason" });
  if ((await countedToday(store, request, "report")) > MOST_REPORTS_A_DAY) return refused(429, "that is enough reports for one day: thank you");
  await store.put(`r:${id}:${drawn(8)}`, JSON.stringify({ id, reason: reason.trim().slice(0, MOST_REASON), at: new Date().toISOString() }));
  return json({ ok: true }, 201);
}

async function mine(request: Request, store: Store, env: Env): Promise<Response> {
  const key = keyOf(request);
  const user = key ? null : await userOf(request, env);
  const kept = key ? await store.get(`o:${await hashed(key)}`) : user ? await store.get(`o:u:${user.id}`) : null;
  if (!kept && !user) return refused(403, "that key is not known here");
  // Somebody signed in who has shared nothing yet has an empty list, under their handle as it is now.
  const record = kept ? (JSON.parse(kept) as Owner) : { games: [] };
  const owner: Owner = user ? { games: record.games, ...(user.handle ? { name: `@${user.handle}` } : {}) } : record;
  const games = [];
  for (const id of owner.games) {
    const game = await store.get(`g:${id}`);
    if (game) {
      const { title, created } = JSON.parse(game) as Shared;
      games.push({ id, title, created });
    }
  }
  return json({ ...(owner.name ? { name: owner.name } : {}), games });
}

async function reports(request: Request, store: Store, env: Env): Promise<Response> {
  if (!isAdmin(request, env)) return refused(403, "not allowed");
  const found = [];
  for (const { name } of (await store.list({ prefix: "r:", limit: 200 })).keys) {
    const kept = await store.get(name);
    if (!kept) continue;
    const said = JSON.parse(kept) as { id: string; reason: string; at: string };
    const game = await store.get(`g:${said.id}`);
    found.push({
      key: name.slice(2),
      ...said,
      title: game ? (JSON.parse(game) as Shared).title : null,
      author: game ? ((JSON.parse(game) as Shared).author ?? null) : null,
    });
  }
  return json({ reports: found });
}
