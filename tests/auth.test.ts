// Signing in with X, run as the site runs it but with SQLite in memory and X played by the test: the way out, the
// way back, who is signed in afterwards, and everything that must not get through.
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { handle, type Env, type Store } from "../share/api.ts";
import { SESSION_SECONDS, nextOf, userOf } from "../share/auth.ts";
import { renderPlayPage } from "../share/ogp.ts";
import { game, levels } from "./helpers.ts";
import { database } from "./sqlite.ts";

const NOW = Date.parse("2026-12-08T10:00:00Z");
const SITE = "https://example.test";

/** X, as much of it as signing in asks: a code is exchanged once for a token, and the token says who it is. */
type Account = { id: string; username: string; name: string; profile_image_url?: string; created_at?: string };
let accounts: Record<string, Account>;
let asked: { url: string; init?: RequestInit }[];
let db: ReturnType<typeof database>;
let env: Env;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  accounts = {
    "code-sato": {
      id: "1001",
      username: "Sato_K",
      name: "Sato",
      profile_image_url: "https://pbs.twimg.com/profile_images/1/a_normal.jpg",
      created_at: "2015-03-01T00:00:00.000Z",
    },
  };
  asked = [];
  db = database();
  env = {
    SCORES: db,
    X_CLIENT_ID: "client-id",
    X_CLIENT_SECRET: "client-secret",
    outside: async (url, init) => {
      asked.push({ url, ...(init ? { init } : {}) });
      if (url.startsWith("https://api.x.com/2/oauth2/token")) {
        const code = new URLSearchParams(String(init?.body)).get("code") ?? "";
        return accounts[code]
          ? Response.json({ token_type: "bearer", access_token: `token-for-${code}` })
          : Response.json({ error: "invalid_request" }, { status: 400 });
      }
      if (url.startsWith("https://api.x.com/2/users/me")) {
        const code = /^Bearer token-for-(.+)$/.exec(new Headers(init?.headers).get("authorization") ?? "")?.[1] ?? "";
        return accounts[code] ? Response.json({ data: accounts[code] }) : Response.json({ title: "Unauthorized" }, { status: 401 });
      }
      throw new Error(`nothing else is asked of another site: ${url}`);
    },
  };
});
afterEach(() => void vi.useRealTimers());

/** A browser: it keeps the cookies it is given and sends them back. */
function browser() {
  const jar = new Map<string, string>();
  const ask = async (method: string, path: string, headers: Record<string, string> = {}, body?: unknown) => {
    const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
    const response = await handle(
      new Request(`${SITE}${path}`, {
        method,
        headers: { ...(cookie ? { cookie } : {}), ...headers },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      env,
    );
    for (const set of response.headers.getSetCookie()) {
      const [pair, ...rest] = set.split("; ");
      const at = pair!.indexOf("=");
      if (rest.includes("Max-Age=0")) jar.delete(pair!.slice(0, at));
      else jar.set(pair!.slice(0, at), pair!.slice(at + 1));
      // Every cookie of this site is for this host alone, over https, and out of a script's reach.
      expect(set).toMatch(/^__Host-mg_\w+=/);
      for (const mark of ["Path=/", "HttpOnly", "Secure", "SameSite=Lax"]) expect(rest).toContain(mark);
    }
    return response;
  };
  /** Out to X and back with a code, as somebody who allowed it there. */
  const signIn = async (code: string, next?: string) => {
    const out = await ask("GET", `/api/auth/x/start${next ? `?next=${encodeURIComponent(next)}` : ""}`);
    const state = new URL(out.headers.get("location")!).searchParams.get("state")!;
    return ask("GET", `/api/auth/x/callback?code=${code}&state=${state}`);
  };
  const me = async () => ((await (await ask("GET", "/api/auth/me")).json()) as { user: { id: string; handle: string } | null }).user;
  return { jar, ask, signIn, me };
}

describe("signing in with X", () => {
  test("the way out asks X for who it is and nothing more, with a challenge only this browser can answer", async () => {
    const one = browser();
    const out = await one.ask("GET", "/api/auth/x/start?next=/%23pebble-pop");
    expect(out.status).toBe(302);
    const to = new URL(out.headers.get("location")!);
    expect(`${to.origin}${to.pathname}`).toBe("https://x.com/i/oauth2/authorize");
    expect(Object.fromEntries(to.searchParams)).toMatchObject({
      response_type: "code",
      client_id: "client-id",
      redirect_uri: `${SITE}/api/auth/x/callback`,
      scope: "tweet.read users.read",
      code_challenge_method: "S256",
    });
    expect(out.headers.get("location")).toContain("scope=tweet.read%20users.read");
    // The challenge is the hash of what the cookie holds; the cookie is not in the address.
    const kept = JSON.parse(decodeURIComponent(one.jar.get("__Host-mg_oauth")!)) as { state: string; verifier: string; next: string };
    expect(kept).toMatchObject({ state: to.searchParams.get("state"), next: "/#pebble-pop" });
    expect(kept.verifier).toMatch(/^[A-Za-z0-9]{64}$/);
    expect(to.searchParams.get("code_challenge")).toBe(createHash("sha256").update(kept.verifier).digest("base64url"));
    expect(out.headers.get("location")).not.toContain(kept.verifier);
  });

  test("back from X: the code is exchanged, the account becomes a user, and the browser is signed in", async () => {
    const one = browser();
    expect(await one.me()).toBeNull();
    const back = await one.signIn("code-sato", "/#pebble-pop");
    expect(back.status).toBe(302);
    expect(back.headers.get("location")).toBe("/#pebble-pop");
    expect(one.jar.has("__Host-mg_oauth")).toBe(false);
    expect(one.jar.get("__Host-mg_session")).toMatch(/^[A-Za-z0-9]{40}$/);

    // What X was asked: the code with the verifier, by the app's own name; then who the token is. Nothing else.
    expect(asked.map((one) => one.url)).toEqual(["https://api.x.com/2/oauth2/token", "https://api.x.com/2/users/me?user.fields=profile_image_url,created_at"]);
    const sent = new URLSearchParams(String(asked[0]!.init!.body));
    expect(Object.fromEntries(sent)).toMatchObject({ grant_type: "authorization_code", code: "code-sato", redirect_uri: `${SITE}/api/auth/x/callback` });
    expect(sent.get("code_verifier")).toMatch(/^[A-Za-z0-9]{64}$/);
    expect(sent.has("client_id")).toBe(false);
    expect(new Headers(asked[0]!.init!.headers).get("authorization")).toBe(`Basic ${btoa("client-id:client-secret")}`);

    const user = (await (await one.ask("GET", "/api/auth/me")).json()) as { user: Record<string, unknown> };
    expect(user).toEqual({
      user: { id: expect.stringMatching(/^[A-Za-z0-9]{16}$/), handle: "Sato_K", displayName: "Sato", avatarUrl: accounts["code-sato"]!.profile_image_url },
    });
    // Kept: the user, which account it is, and the hash of the cookie's token. Not the token, and nothing of X's.
    expect(db.raw.prepare("SELECT provider, provider_sub, provider_created_at FROM identities").all()).toEqual([
      { provider: "x", provider_sub: "1001", provider_created_at: "2015-03-01T00:00:00.000Z" },
    ]);
    const session = db.raw.prepare("SELECT token_hash, expires_at FROM sessions").all() as { token_hash: string; expires_at: number }[];
    expect(session).toEqual([
      { token_hash: createHash("sha256").update(one.jar.get("__Host-mg_session")!).digest("hex"), expires_at: NOW / 1000 + SESSION_SECONDS },
    ]);
    const everything = JSON.stringify(["users", "identities", "sessions"].map((table) => db.raw.prepare(`SELECT * FROM ${table}`).all()));
    expect(everything).not.toContain("token-for-");
    expect(everything).not.toContain(one.jar.get("__Host-mg_session")!);

    // The rest of the service knows them by the cookie.
    const cookie = `__Host-mg_session=${one.jar.get("__Host-mg_session")}`;
    expect(await userOf(new Request(`${SITE}/api/anything`, { headers: { cookie } }), env)).toMatchObject({ handle: "Sato_K" });
    expect(await userOf(new Request(`${SITE}/api/anything`), env)).toBeNull();
  });

  test("an app registered without a secret says who it is in the body", async () => {
    delete env.X_CLIENT_SECRET;
    // (And a way back to an address with letters of another script is a redirect like any other.)
    expect((await browser().signIn("code-sato", "/?q=日本")).headers.get("location")).toBe("/?q=%E6%97%A5%E6%9C%AC");
    expect(new URLSearchParams(String(asked[0]!.init!.body)).get("client_id")).toBe("client-id");
    expect(new Headers(asked[0]!.init!.headers).has("authorization")).toBe(false);
  });

  test("signing in again is the same user, with the handle X gives them now; a handle given up is free for its new holder", async () => {
    const one = browser();
    await one.signIn("code-sato");
    const first = (await one.me())!;
    // Sato renames; somebody else takes the old handle, written differently.
    accounts["code-sato"] = { ...accounts["code-sato"]!, username: "sato_new" };
    accounts["code-lark"] = { id: "2002", username: "SATO_k", name: "Lark" };
    const other = browser();
    await other.signIn("code-lark");
    const lark = (await other.me())!;
    expect(lark).toMatchObject({ handle: "SATO_k" });
    expect(lark.id).not.toBe(first.id);
    // Sato, not yet signed in again, is still Sato — under no X handle — and their browser is still signed in.
    expect(await one.me()).toMatchObject({ id: first.id, handle: "" });
    await browser().signIn("code-sato");
    expect(await one.me()).toMatchObject({ id: first.id, handle: "sato_new" });
    expect(db.raw.prepare("SELECT COUNT(*) AS n FROM users").get()).toEqual({ n: 2 });
    expect(db.raw.prepare("SELECT COUNT(*) AS n FROM sessions").get()).toEqual({ n: 3 });
  });

  test("two browsers signing a new account in at one moment are one user", async () => {
    // The second browser's whole sign-in happens just as the first is about to claim the account.
    const real = db.prepare.bind(db);
    let between = true;
    const two = browser();
    env.SCORES = {
      prepare: (sql) => {
        const statement = real(sql);
        if (!between || !sql.includes("INSERT INTO identities")) return statement;
        return {
          ...statement,
          bind: (...values) => {
            const bound = statement.bind(...values);
            return {
              ...bound,
              run: async () => {
                between = false;
                await two.signIn("code-sato");
                return bound.run();
              },
            };
          },
        };
      },
    };
    const one = browser();
    expect((await one.signIn("code-sato")).status).toBe(302);
    const [first, second] = [await one.me(), await two.me()];
    expect(first).toMatchObject({ handle: "Sato_K" });
    expect(second).toEqual(first);
    expect(db.raw.prepare("SELECT id, handle FROM users").all()).toEqual([{ id: first!.id, handle: "Sato_K" }]);
    expect(db.raw.prepare("SELECT COUNT(*) AS n FROM identities").get()).toEqual({ n: 1 });
  });

  test("a term ends thirty days after the browser was last seen, and is renewed past its half", async () => {
    const one = browser();
    await one.signIn("code-sato");
    vi.setSystemTime(NOW + 10 * 86_400_000);
    expect((await one.ask("GET", "/api/auth/me")).headers.getSetCookie()).toEqual([]);
    vi.setSystemTime(NOW + 20 * 86_400_000);
    expect((await one.ask("GET", "/api/auth/me")).headers.getSetCookie()[0]).toMatch(/^__Host-mg_session=.+Max-Age=2592000/);
    vi.setSystemTime(NOW + 45 * 86_400_000);
    expect(await one.me()).not.toBeNull();
    vi.setSystemTime(NOW + 80 * 86_400_000);
    expect(await one.me()).toBeNull();
    // Terms that ended are cleared away when somebody next signs in.
    await browser().signIn("code-sato");
    expect(db.raw.prepare("SELECT COUNT(*) AS n FROM sessions").get()).toEqual({ n: 1 });
  });

  test("signing out ends this browser's term, and only when asked from a page of this site", async () => {
    const one = browser();
    const two = browser();
    await one.signIn("code-sato");
    await two.signIn("code-sato");
    expect((await one.ask("POST", "/api/auth/logout", { origin: "https://elsewhere.test" })).status).toBe(403);
    expect((await one.ask("POST", "/api/auth/logout")).status).toBe(403);
    expect(await one.me()).not.toBeNull();
    expect((await one.ask("POST", "/api/auth/logout", { origin: SITE })).status).toBe(200);
    expect(one.jar.has("__Host-mg_session")).toBe(false);
    expect(await one.me()).toBeNull();
    expect(await two.me()).not.toBeNull();
  });

  test("what does not get through: another browser's way back, a wrong state, a code X does not know, an account that is not one", async () => {
    const one = browser();
    const out = await one.ask("GET", "/api/auth/x/start");
    const state = new URL(out.headers.get("location")!).searchParams.get("state")!;
    // The address of the way back, opened in a browser that did not begin it.
    expect((await browser().ask("GET", `/api/auth/x/callback?code=code-sato&state=${state}`)).status).toBe(400);
    expect((await one.ask("GET", "/api/auth/x/callback?code=code-sato&state=not-the-state")).status).toBe(400);
    // The cookie of the way out is used once: after a refusal it is gone.
    expect(one.jar.has("__Host-mg_oauth")).toBe(false);
    expect(asked).toEqual([]);

    expect((await one.signIn("code-nobody")).status).toBe(502);
    accounts["code-odd"] = { id: "not a number", username: "x", name: "x" };
    expect((await one.signIn("code-odd")).status).toBe(502);
    accounts["code-odd"] = { id: "3003", username: "a name with spaces", name: "x" };
    expect((await one.signIn("code-odd")).status).toBe(502);
    // X cannot be reached at all: the same answer, not an error of this site's, and the cookie of the way out goes.
    const reach = env.outside!;
    env.outside = async () => {
      throw new TypeError("fetch failed");
    };
    expect((await one.signIn("code-sato")).status).toBe(502);
    expect(one.jar.has("__Host-mg_oauth")).toBe(false);
    env.outside = reach;
    expect(await one.me()).toBeNull();
    expect(db.raw.prepare("SELECT COUNT(*) AS n FROM users").get()).toEqual({ n: 0 });

    // Turned down at X: back where they were, signed in as nobody.
    await one.ask("GET", "/api/auth/x/start?next=/%23grove-doubles");
    const refusedAtX = await one.ask("GET", "/api/auth/x/callback?error=access_denied&state=whatever");
    expect([refusedAtX.status, refusedAtX.headers.get("location")]).toEqual([302, "/#grove-doubles"]);
    // A picture from anywhere but X's own pictures is not kept.
    accounts["code-odd"] = { id: "3003", username: "odd", name: "", profile_image_url: "https://elsewhere.test/a.png" };
    await one.signIn("code-odd");
    expect((await (await one.ask("GET", "/api/auth/me")).json()) as unknown).toMatchObject({ user: { handle: "odd", displayName: "odd", avatarUrl: null } });
    // A cookie that is no token of this site is nobody.
    expect(await userOf(new Request(`${SITE}/x`, { headers: { cookie: "__Host-mg_session=' OR 1=1 --" } }), env)).toBeNull();
  });

  test("after signing in the way leads to a path of this site, never to another site", () => {
    expect(nextOf("/games/sato/abc?x=1#top")).toBe("/games/sato/abc?x=1#top");
    // Letters of other scripts go out as an address writes them: a header holds nothing else.
    expect(nextOf("/?q=日本#面")).toBe("/?q=%E6%97%A5%E6%9C%AC#%E9%9D%A2");
    expect(nextOf("/a\u0007b")).toBe("/");
    for (const elsewhere of [null, "", "https://elsewhere.test/", "//elsewhere.test", "/\\elsewhere.test", "games", "/a b", `/${"a".repeat(600)}`])
      expect(nextOf(elsewhere)).toBe("/");
  });

  test("a site without signing in says so, and answers who is signed in with nobody", async () => {
    for (const without of [{ SCORES: db }, { X_CLIENT_ID: "client-id" }, {}] as Env[]) {
      env = without;
      const one = browser();
      expect((await one.ask("GET", "/api/auth/x/start")).status).toBe(503);
      expect((await one.ask("GET", "/api/auth/x/callback?code=a&state=b")).status).toBe(503);
      // (And that nothing is shared there: a site with no signing in shares only where it says so itself.)
      expect(await (await one.ask("GET", "/api/auth/me")).json()).toEqual({ user: null, signIn: false, sharing: false });
      env = { ...without, SHARE_WITHOUT_SIGN_IN: "1" };
      expect(await (await browser().ask("GET", "/api/auth/me")).json()).toEqual({ user: null, signIn: false, sharing: true });
      expect((await one.ask("POST", "/api/auth/logout", { origin: SITE })).status).toBe(200);
    }
  });
});

describe("sharing a game as somebody signed in", () => {
  const PAGE = "<!doctype html><html><head><title>A game — MulmoGames</title></head><body></body></html>";
  const bundle = () => ({ game: JSON.parse(JSON.stringify(game("lantern-keeper"))) as unknown, levels: levels(game("lantern-keeper")).slice(0, 1) });
  const here = { origin: SITE };
  let kept: Map<string, string>;
  const page = (path: string) => renderPlayPage(new Request(`${SITE}${path}`), { ...env, page: async () => PAGE }, path.split("/").pop()!.split("?")[0]!);
  beforeEach(() => {
    kept = new Map();
    const store: Store = {
      get: async (key) => kept.get(key) ?? null,
      put: async (key, value) => void kept.set(key, value),
      delete: async (key) => void kept.delete(key),
      list: async ({ prefix }) => ({ keys: [...kept.keys()].filter((name) => name.startsWith(prefix)).map((name) => ({ name })) }),
    };
    env.GAMES = store;
  });

  test("it is theirs by who they are: no key, their handle as its maker, and an address under it", async () => {
    const one = browser();
    await one.signIn("code-sato");
    const user = (await one.me())!;
    const shared = await one.ask("POST", "/api/games", here, bundle());
    expect(shared.status).toBe(201);
    const made = (await shared.json()) as { id: string; path: string; author: string; key?: string };
    expect(made).toMatchObject({ path: `/games/Sato_K/${made.id}`, author: "@Sato_K" });
    expect(made.key).toBeUndefined();
    expect(JSON.parse(kept.get(`g:${made.id}`)!)).toMatchObject({ owner: `u:${user.id}`, author: "@Sato_K" });
    // Anybody reads it, signed in or not; whose it is by id is never told.
    const read = (await (await browser().ask("GET", `/api/games/${made.id}`)).json()) as Record<string, unknown>;
    expect(read).toMatchObject({ id: made.id, author: "@Sato_K", path: `/games/Sato_K/${made.id}` });
    expect(JSON.stringify(read)).not.toContain(user.id);
    // Their list, by the cookie alone.
    expect(await (await one.ask("GET", "/api/owner")).json()).toEqual({ name: "@Sato_K", games: [expect.objectContaining({ id: made.id })] });
    expect((await browser().ask("GET", "/api/owner")).status).toBe(403);

    // Taken down by them, from a page of this site — not by another, not from elsewhere.
    const other = browser();
    accounts["code-lark"] = { id: "2002", username: "lark", name: "Lark" };
    await other.signIn("code-lark");
    expect(await (await other.ask("GET", "/api/owner")).json()).toEqual({ name: "@lark", games: [] });
    expect((await other.ask("DELETE", `/api/games/${made.id}`, here)).status).toBe(403);
    expect((await one.ask("DELETE", `/api/games/${made.id}`, { origin: "https://elsewhere.test" })).status).toBe(403);
    expect((await one.ask("DELETE", `/api/games/${made.id}`, here)).status).toBe(200);
    expect(kept.has(`g:${made.id}`)).toBe(false);
  });

  test("a cookie alone is not enough from another site, and an account set aside shares nothing", async () => {
    const one = browser();
    await one.signIn("code-sato");
    expect((await one.ask("POST", "/api/games", { origin: "https://elsewhere.test" }, bundle())).status).toBe(403);
    expect((await one.ask("POST", "/api/games", {}, bundle())).status).toBe(403);
    db.raw.prepare("UPDATE users SET blocked = 1").run();
    expect((await one.ask("POST", "/api/games", here, bundle())).status).toBe(403);
    expect([...kept.keys()].filter((name) => name.startsWith("g:"))).toEqual([]);
    // Who they are is still answered, without the mark.
    expect(await (await one.ask("GET", "/api/auth/me")).json()).toEqual({ user: expect.not.objectContaining({ blocked: expect.anything() }) });
  });

  test("where the site has signing in, a game is shared by somebody signed in and nobody else", async () => {
    // Nobody in particular, and a key: both are asked to sign in. (A key that is sent says who it is whatever the cookie.)
    const anybody = await browser().ask("POST", "/api/games", {}, { ...bundle(), name: "Sato" });
    expect([anybody.status, await anybody.json()]).toEqual([401, expect.objectContaining({ signIn: true })]);
    const one = browser();
    await one.signIn("code-sato");
    const key = "k".repeat(32);
    expect((await one.ask("POST", "/api/games", { ...here, authorization: `Bearer ${key}` }, bundle())).status).toBe(401);
    expect((await one.ask("POST", "/api/games", here, bundle())).status).toBe(201);

    // A game shared with a key, as on a site with no signing in (the same store): with a name chosen, and a key told.
    const assisted = await handle(new Request(`${SITE}/api/games`, { method: "POST", body: JSON.stringify({ ...bundle(), name: "Sato" }) }), {
      ...env,
      X_CLIENT_ID: undefined,
      SHARE_WITHOUT_SIGN_IN: "1",
    });
    const made = (await assisted.json()) as { id: string; path: string; key: string; author: string };
    expect(made).toMatchObject({ path: `/p/${made.id}`, author: "Sato" });
    expect(made.key).toMatch(/^[A-Za-z0-9]{32}$/);
    // What was shared with a key is still its holder's to list and to take down, here as anywhere.
    const held = { authorization: `Bearer ${made.key}` };
    expect(await (await browser().ask("GET", "/api/owner", held)).json()).toMatchObject({ games: [expect.objectContaining({ id: made.id })] });
    expect((await browser().ask("DELETE", `/api/games/${made.id}`, held)).status).toBe(200);
    // No chosen name can look like a handle.
    const named = await handle(new Request(`${SITE}/api/games`, { method: "POST", body: JSON.stringify({ ...bundle(), name: "@Sato_K" }) }), {
      ...env,
      X_CLIENT_ID: undefined,
      SHARE_WITHOUT_SIGN_IN: "1",
    });
    expect(named.status).toBe(400);

    // A site with no signing in shares nothing: nobody puts anything here without it being known whose it is.
    delete env.X_CLIENT_ID;
    const closed = await browser().ask("POST", "/api/games", {}, { ...bundle(), name: "Lark" });
    expect([closed.status, await closed.json()]).toEqual([403, expect.objectContaining({ sharing: false, error: expect.stringMatching(/not open/) })]);
    // Unless it says so itself (a machine of one's own, a test): then with names and keys.
    env.SHARE_WITHOUT_SIGN_IN = "1";
    const before = await browser().ask("POST", "/api/games", {}, { ...bundle(), name: "Lark" });
    expect([before.status, await before.json()]).toEqual([201, expect.objectContaining({ author: "Lark", key: expect.any(String) })]);
  });

  test("a game has one address: under the handle its maker has now, or /p/ if it was shared with a key", async () => {
    const one = browser();
    await one.signIn("code-sato");
    const { id } = (await (await one.ask("POST", "/api/games", here, bundle())).json()) as { id: string };
    const at = await page(`/games/Sato_K/${id}`);
    expect(at.status).toBe(200);
    const html = await at.text();
    expect(html).toContain(`<meta property="og:url" content="${SITE}/games/Sato_K/${id}" />`);
    expect(html).toContain("by @Sato_K");
    // Written another way — the old address, another's handle, another case — it is sent on, with what was asked.
    for (const other of [`/p/${id}`, `/games/somebody/${id}`, `/games/sato_k/${id}`]) {
      const sent = await page(`${other}?seed=5`);
      expect([sent.status, sent.headers.get("location")]).toEqual([302, `/games/Sato_K/${id}?seed=5`]);
    }
    // They rename at X and sign in again: the game moves with them, and the old address still finds it.
    accounts["code-sato"] = { ...accounts["code-sato"]!, username: "sato_new" };
    await browser().signIn("code-sato");
    expect((await page(`/games/Sato_K/${id}`)).headers.get("location")).toBe(`/games/sato_new/${id}`);
    expect(await (await page(`/games/sato_new/${id}`)).text()).toContain("by @sato_new");
    expect(await (await browser().ask("GET", `/api/games/${id}`)).json()).toMatchObject({ author: "@sato_new", path: `/games/sato_new/${id}` });

    // Their handle goes to another account before they sign in again: the game names nobody and is at /p/ — never
    // under the stand-in that holds their id, and not under a handle that is somebody else's now.
    accounts["code-lark"] = { id: "2002", username: "Sato_New", name: "Lark" };
    await browser().signIn("code-lark");
    const user = (await one.me())!;
    expect(user.handle).toBe("");
    const nobodys = (await (await browser().ask("GET", `/api/games/${id}`)).json()) as Record<string, unknown>;
    expect(nobodys).toMatchObject({ path: `/p/${id}` });
    expect(nobodys.author).toBeUndefined();
    expect((await page(`/games/Sato_New/${id}`)).headers.get("location")).toBe(`/p/${id}`);
    const plainPage = await (await page(`/p/${id}`)).text();
    expect(plainPage).not.toContain(user.id);
    expect(plainPage).not.toContain("@");
    // What they share meanwhile is nobody's in particular, and still theirs to list and take down.
    const meanwhile = (await (await one.ask("POST", "/api/games", here, bundle())).json()) as { id: string; path: string; author?: string };
    expect(meanwhile).toMatchObject({ path: `/p/${meanwhile.id}` });
    expect(meanwhile.author).toBeUndefined();
    expect(JSON.stringify(await (await one.ask("GET", "/api/owner")).json())).not.toContain(user.id);
    // Signed in again under a handle of their own, everything is theirs by name once more.
    accounts["code-sato"] = { ...accounts["code-sato"]!, username: "sato_third" };
    await browser().signIn("code-sato");
    expect(await (await browser().ask("GET", `/api/games/${meanwhile.id}`)).json()).toMatchObject({
      author: "@sato_third",
      path: `/games/sato_third/${meanwhile.id}`,
    });

    // A game shared with a key is at /p/, and nowhere under a handle.
    const keyed = (await (
      await handle(new Request(`${SITE}/api/games`, { method: "POST", body: JSON.stringify(bundle()) }), {
        ...env,
        X_CLIENT_ID: undefined,
        SHARE_WITHOUT_SIGN_IN: "1",
      })
    ).json()) as {
      id: string;
    };
    expect((await page(`/p/${keyed.id}`)).status).toBe(200);
    expect((await page(`/games/sato_third/${keyed.id}`)).headers.get("location")).toBe(`/p/${keyed.id}`);
    // No such game: the page itself, which says so.
    expect((await page("/games/Sato_K/Nope12345678")).status).toBe(200);
  });
});
