// An assistant signed in for somebody: this site as the authorization server of its own MCP server, asked as an
// assistant's host asks it — what it reads first, registering, the person's yes, the code traded for a token, and a
// game shared with it under their name. And everything that must not get through.
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Env, Store } from "../share/api.ts";
import { serve, type McpEnv } from "../share/mcp.ts";
import { MOST_CLIENTS_A_DAY, SCOPE, TOKEN_SECONDS, oauth } from "../share/oauth.ts";
import { game, levels } from "./helpers.ts";
import { database } from "./sqlite.ts";

const NOW = Date.parse("2026-12-08T10:00:00Z");
const SITE = "https://example.test";
const HOST = "https://assistant.example/callback";
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const s256 = (text: string) => createHash("sha256").update(text).digest("base64url");
const VERIFIER = "v".repeat(64);

function memory(): Store {
  const kept = new Map<string, string>();
  return {
    get: async (key) => kept.get(key) ?? null,
    put: async (key, value) => void kept.set(key, value),
    delete: async (key) => void kept.delete(key),
    list: async ({ prefix }) => ({ keys: [...kept.keys()].filter((name) => name.startsWith(prefix)).map((name) => ({ name })) }),
  };
}
let db: ReturnType<typeof database>;
let env: McpEnv;
const SESSION = "s".repeat(40);
beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  db = database();
  env = { SCORES: db, X_CLIENT_ID: "client-id", GAMES: memory(), guide: async () => "# Writing a game", view: async () => "<!doctype html>" };
  const at = new Date(NOW).toISOString();
  db.raw
    .prepare("INSERT INTO users (id, handle, handle_lower, display_name, created_at, updated_at) VALUES ('sato000000000001', 'Sato_K', 'sato_k', 'Sato', ?, ?)")
    .run(at, at);
  db.raw
    .prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, 'sato000000000001', ?, ?)")
    .run(sha(SESSION), NOW / 1000 + 3600, at);
});
afterEach(() => void vi.useRealTimers());
const later = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000);

type Sent = { method?: string; headers?: Record<string, string>; body?: string; signedIn?: boolean };
const ask = async (path: string, { method = "GET", headers = {}, body, signedIn = false }: Sent = {}, e: Env = env) =>
  (await oauth(
    new Request(`${SITE}${path}`, {
      method,
      headers: { ...(signedIn ? { cookie: `__Host-mg_session=${SESSION}` } : {}), ...headers },
      ...(body === undefined ? {} : { body }),
    }),
    e,
  ))!;
const register = async (more: Record<string, unknown> = {}) =>
  ask("/oauth/register", { method: "POST", body: JSON.stringify({ redirect_uris: [HOST], client_name: "An Assistant", ...more }) });
const authorizing = (client: string, more: Record<string, string> = {}) =>
  `/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: client, redirect_uri: HOST, code_challenge: s256(VERIFIER), code_challenge_method: "S256", state: "st-1", resource: `${SITE}/mcp`, ...more })}`;
const answer = (request: string, said: "yes" | "no", headers: Record<string, string> = { origin: SITE }, signedIn = true) =>
  ask("/oauth/authorize", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", ...headers },
    body: new URLSearchParams({ request, answer: said }).toString(),
    signedIn,
  });
const trade = (fields: Record<string, string>) =>
  ask("/oauth/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", redirect_uri: HOST, code_verifier: VERIFIER, resource: `${SITE}/mcp`, ...fields }).toString(),
  });
/** The whole way, as a host and somebody who says yes: what comes back is the code, and the client it was given to. */
async function allowed(): Promise<{ client: string; code: string }> {
  const client = ((await (await register()).json()) as { client_id: string }).client_id;
  const waiting = new URL((await ask(authorizing(client))).headers.get("location")!).searchParams.get("request")!;
  const sentBack = new URL((await answer(waiting, "yes")).headers.get("location")!);
  return { client, code: sentBack.searchParams.get("code")! };
}
const tokenFor = async (): Promise<string> => {
  const { client, code } = await allowed();
  return ((await (await trade({ code, client_id: client })).json()) as { access_token: string }).access_token;
};

const bundle = () => ({ game: JSON.parse(JSON.stringify(game("lantern-keeper"))), levels: levels(game("lantern-keeper")).slice(0, 1) });
const mcp = async (method: string, params: unknown, token?: string, e: McpEnv = env) =>
  serve(
    new Request(`${SITE}/mcp`, {
      method: "POST",
      headers: token ? { authorization: `Bearer ${token}` } : {},
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
    e,
  );
const result = async (response: Response) => ((await response.json()) as { result: any }).result;

describe("what a host reads first", () => {
  test("the MCP server says where it is signed in for, at its own path and at the root; the site says how", async () => {
    for (const path of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"]) {
      const response = await ask(path);
      expect(response.headers.get("access-control-allow-origin")).toBe("*");
      expect(await response.json()).toEqual({
        resource: `${SITE}/mcp`,
        authorization_servers: [SITE],
        scopes_supported: [SCOPE],
        bearer_methods_supported: ["header"],
        resource_name: "MulmoGames",
      });
    }
    expect(await (await ask("/.well-known/oauth-authorization-server")).json()).toEqual({
      issuer: SITE,
      authorization_endpoint: `${SITE}/oauth/authorize`,
      token_endpoint: `${SITE}/oauth/token`,
      registration_endpoint: `${SITE}/oauth/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      scopes_supported: [SCOPE],
      authorization_response_iss_parameter_supported: true,
    });
    // Any other address is not this service's.
    expect(await oauth(new Request(`${SITE}/.well-known/security.txt`), env)).toBeNull();
    expect(await oauth(new Request(`${SITE}/api/check`), env)).toBeNull();
  });

  test("a site that signs nobody in has none of it, and its MCP server keeps nothing for anybody", async () => {
    const without: McpEnv = { ...env };
    delete without.X_CLIENT_ID;
    expect((await ask("/.well-known/oauth-protected-resource", {}, without)).status).toBe(404);
    expect((await ask("/oauth/register", { method: "POST", body: "{}" }, without)).status).toBe(404);
    // Nothing is put there by nobody: there is no tool that shares a game or attaches a picture, and the words say so.
    const tools = (await result(await mcp("tools/list", {}, undefined, without))).tools as any[];
    expect(tools.map((tool) => tool.name).sort()).toEqual(["check_game", "get_authoring_guide", "play_game", "show_game"]);
    const said = (await result(await mcp("initialize", { protocolVersion: "2025-06-18" }, undefined, without))).instructions as string;
    expect(said).toMatch(/Sharing is not open on this site yet/);
    expect(said).not.toMatch(/Call share_game only when/);
    // Asked all the same (a host that kept an old list), each says no — whatever token is sent, which is not read.
    for (const [name, args] of [
      ["share_game", bundle()],
      ["upload_image", { image: { download_url: "https://files.oaiusercontent.com/a.png" } }],
    ] as const) {
      const refused = await result(await mcp("tools/call", { name, arguments: args }, "mgo_" + "x".repeat(48), without));
      expect(refused.isError, name).toBe(true);
      expect(refused.content[0].text, name).toMatch(/needs the user signed in, which is not set up here/);
      expect(refused._meta, name).toBeUndefined();
    }
    const played = await result(await mcp("tools/call", { name: "play_game", arguments: bundle() }, undefined, without));
    expect(played.content[0].text).toMatch(/this site shares nothing yet/);

    // A site that says so itself (a machine of one's own, a test) goes on with keys, as before there was signing in.
    const open: McpEnv = { ...without, SHARE_WITHOUT_SIGN_IN: "1" };
    const offered = (await result(await mcp("tools/list", {}, undefined, open))).tools as any[];
    const share = offered.find((tool) => tool.name === "share_game");
    expect(Object.keys(share.inputSchema.properties)).toContain("key");
    expect(share.securitySchemes).toBeUndefined();
    expect(offered.some((tool) => tool.name === "upload_image")).toBe(true);
    const shared = await result(await mcp("tools/call", { name: "share_game", arguments: bundle() }, "mgo_" + "x".repeat(48), open));
    expect(shared.content[0].text).toMatch(/keep this key/);
  });
});

describe("a host registers itself", () => {
  test("with the addresses a code may go to: https, or this machine's own", async () => {
    const made = await register({ redirect_uris: [HOST, "http://localhost:8123/cb", "http://127.0.0.1/cb"] });
    expect(made.status).toBe(201);
    expect(await made.json()).toEqual({
      client_id: expect.stringMatching(/^[A-Za-z0-9]{24}$/),
      client_id_issued_at: NOW / 1000,
      client_name: "An Assistant",
      redirect_uris: [HOST, "http://localhost:8123/cb", "http://127.0.0.1/cb"],
      grant_types: ["authorization_code"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    });
    for (const not of [
      [],
      "https://a.example/cb",
      ["http://a.example/cb"],
      ["javascript:alert(1)"],
      ["https://a.example/cb#here"],
      ["not an address"],
      Array(6).fill(HOST),
      [`https://a.example/${"x".repeat(520)}`],
    ]) {
      const refused = await register({ redirect_uris: not });
      expect([refused.status, ((await refused.json()) as { error: string }).error], JSON.stringify(not).slice(0, 60)).toEqual([400, "invalid_redirect_uri"]);
    }
    // A name is kept as words to show: nothing that hides or turns the line about, and not long.
    const named = (await (await register({ client_name: `Kind‮\u0007 Helper ${"x".repeat(200)}` })).json()) as { client_name: string };
    expect(named.client_name).toBe(`Kind Helper ${"x".repeat(68)}`);
  });

  test("so many a day, whoever asks", async () => {
    const at = new Date(NOW - 60_000).toISOString();
    const add = db.raw.prepare("INSERT INTO oauth_clients (client_id, redirect_uris, created_at) VALUES (?, '[]', ?)");
    for (let n = 0; n < MOST_CLIENTS_A_DAY - 1; n++) add.run(`c${n}`, at);
    expect((await register()).status).toBe(201);
    expect((await register()).status).toBe(429);
    later(86_400);
    expect((await register()).status).toBe(201);
  });
});

describe("the person says yes", () => {
  test("a host that is not known, or wants the answer somewhere it never said, is told so here and sent nowhere", async () => {
    const client = ((await (await register()).json()) as { client_id: string }).client_id;
    for (const path of [
      authorizing("nobody"),
      authorizing(client, { redirect_uri: "https://elsewhere.example/cb" }),
      authorizing(client, { redirect_uri: `${HOST}/more` }),
    ]) {
      const response = await ask(path);
      expect(response.status).toBe(400);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("content-type")).toContain("text/html");
    }
    // What else is wrong goes back to the host, with its state and who answers.
    for (const [more, error] of [
      [{ response_type: "token" }, "unsupported_response_type"],
      [{ code_challenge_method: "plain" }, "invalid_request"],
      [{ code_challenge: "short" }, "invalid_request"],
      [{ resource: "https://another.example/mcp" }, "invalid_target"],
    ] as const) {
      const to = new URL((await ask(authorizing(client, more))).headers.get("location")!);
      expect([to.origin + to.pathname, to.searchParams.get("error"), to.searchParams.get("state"), to.searchParams.get("iss")]).toEqual([
        HOST,
        error,
        "st-1",
        SITE,
      ]);
    }
    expect(db.raw.prepare("SELECT COUNT(*) AS n FROM oauth_requests").get()).toEqual({ n: 0 });
  });

  test("somebody not signed in signs in with X as on any page, and comes back to the question", async () => {
    const client = ((await (await register({ client_name: '<script>alert("x")</script>' })).json()) as { client_id: string }).client_id;
    const kept = await ask(authorizing(client));
    expect(kept.status).toBe(302);
    const waiting = new URL(kept.headers.get("location")!);
    expect(waiting.origin + waiting.pathname).toBe(`${SITE}/oauth/authorize`);
    const id = waiting.searchParams.get("request")!;
    const out = await ask(`/oauth/authorize?request=${id}`);
    expect(out.headers.get("location")).toBe(`${SITE}/api/auth/x/start?next=${encodeURIComponent(`/oauth/authorize?request=${id}`)}`);

    // Signed in, they are asked — in words alone, on a page nothing else can hold, with the host's name as text.
    const page = await ask(`/oauth/authorize?request=${id}`, { signedIn: true });
    expect(page.status).toBe(200);
    expect(page.headers.get("x-frame-options")).toBe("DENY");
    expect(page.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(page.headers.get("cache-control")).toBe("no-store");
    // The page's form must say where it comes from: under "no-referrer" a browser sends it as from nowhere.
    expect(page.headers.get("referrer-policy")).toBe("same-origin");
    const html = await page.text();
    expect(html).toContain("@Sato_K");
    expect(html).toContain("https://assistant.example");
    expect(html).not.toContain("<script");
    expect(html).toContain("&#60;script&#62;");
    expect(html).toContain(`name="request" value="${id}"`);
    expect(await (await ask(`/oauth/authorize?request=${id}`, { signedIn: true, headers: { "accept-language": "ja,en;q=0.8" } })).text()).toContain("許可する");

    // Ten minutes, and it waits no longer.
    later(601);
    expect((await ask(`/oauth/authorize?request=${id}`, { signedIn: true })).status).toBe(400);
  });

  test("the answer is somebody signed in's, from this site's own page, given once", async () => {
    const client = ((await (await register()).json()) as { client_id: string }).client_id;
    const waiting = async () => new URL((await ask(authorizing(client))).headers.get("location")!).searchParams.get("request")!;
    const id = await waiting();
    expect((await answer(id, "yes", { origin: "https://elsewhere.example" })).status).toBe(403);
    expect((await answer(id, "yes", {})).status).toBe(403);
    expect((await answer(id, "yes", { origin: SITE }, false)).status).toBe(401);
    expect(db.raw.prepare("SELECT COUNT(*) AS n FROM oauth_codes").get()).toEqual({ n: 0 });

    const no = new URL((await answer(id, "no")).headers.get("location")!);
    expect([no.searchParams.get("error"), no.searchParams.get("state"), no.searchParams.get("iss"), no.searchParams.get("code")]).toEqual([
      "access_denied",
      "st-1",
      SITE,
      null,
    ]);
    // Answered: the same question takes no second answer.
    expect((await answer(id, "yes")).status).toBe(400);

    const yes = new URL((await answer(await waiting(), "yes")).headers.get("location")!);
    expect(yes.origin + yes.pathname).toBe(HOST);
    expect(yes.searchParams.get("code")).toMatch(/^[A-Za-z0-9]{48}$/);
    expect([yes.searchParams.get("state"), yes.searchParams.get("iss")]).toEqual(["st-1", SITE]);
    // Only the code's hash is kept.
    expect(db.raw.prepare("SELECT code_hash FROM oauth_codes").all()).toEqual([{ code_hash: sha(yes.searchParams.get("code")!) }]);

    // Somebody set aside is asked nothing and allows nothing.
    const other = await waiting();
    db.raw.exec("UPDATE users SET blocked = 1");
    expect((await ask(`/oauth/authorize?request=${other}`, { signedIn: true })).status).toBe(403);
    expect((await answer(other, "yes")).status).toBe(403);
  });
});

describe("the code is traded for a token", () => {
  test("once, by the host it was given to, for the address it was sent to, with the words only that host knows", async () => {
    const { client, code } = await allowed();
    const traded = await trade({ code, client_id: client });
    expect(traded.status).toBe(200);
    expect(traded.headers.get("cache-control")).toBe("no-store");
    const body = (await traded.json()) as { access_token: string };
    expect(body).toEqual({ access_token: expect.stringMatching(/^mgo_[A-Za-z0-9]{48}$/), token_type: "Bearer", expires_in: TOKEN_SECONDS, scope: SCOPE });
    expect(db.raw.prepare("SELECT token_hash, user_id, client_id FROM oauth_tokens").all()).toEqual([
      { token_hash: sha(body.access_token), user_id: "sato000000000001", client_id: client },
    ]);
    // The code is spent.
    expect(await (await trade({ code, client_id: client })).json()).toMatchObject({ error: "invalid_grant" });
  });

  test("anything else gets nothing, and spends the code", async () => {
    const wrongs: Record<string, string>[] = [{ code_verifier: "w".repeat(64) }, { client_id: "another" }, { redirect_uri: "https://elsewhere.example/cb" }];
    for (const wrong of wrongs) {
      const { client, code } = await allowed();
      const refused = await trade({ code, client_id: client, ...wrong });
      expect([refused.status, ((await refused.json()) as { error: string }).error], JSON.stringify(wrong)).toEqual([400, "invalid_grant"]);
      expect((await trade({ code, client_id: client })).status, "a code that was tried is gone").toBe(400);
    }
    const { client, code } = await allowed();
    expect(((await (await trade({ code, client_id: client, grant_type: "refresh_token" })).json()) as { error: string }).error).toBe("unsupported_grant_type");
    expect(((await (await trade({ code: "nothing", client_id: client })).json()) as { error: string }).error).toBe("invalid_grant");
    expect(((await (await trade({ code, client_id: client, resource: "https://another.example" })).json()) as { error: string }).error).toBe("invalid_target");
    // Five minutes.
    const late = await allowed();
    later(301);
    expect((await trade({ code: late.code, client_id: late.client })).status).toBe(400);
    expect(db.raw.prepare("SELECT COUNT(*) AS n FROM oauth_tokens").get()).toEqual({ n: 0 });
  });
});

describe("the MCP server, with somebody signed in through the host", () => {
  test("what keeps nothing is for anybody; attaching a picture and sharing say they need somebody, and sharing asks no name and no key", async () => {
    const tools = (await result(await mcp("tools/list", {}))).tools as any[];
    for (const tool of tools) {
      const schemes = ["share_game", "upload_image"].includes(tool.name) ? [{ type: "oauth2", scopes: [SCOPE] }] : [{ type: "noauth" }];
      expect(tool.securitySchemes, tool.name).toEqual(schemes);
      expect(tool._meta.securitySchemes, tool.name).toEqual(schemes);
    }
    const share = tools.find((tool) => tool.name === "share_game");
    expect(Object.keys(share.inputSchema.properties).sort()).toEqual(["cover", "draft", "fresh", "from", "game", "levels", "unlist", "update"]);
    expect(share.description).toContain("draft");
    expect(share._meta.ui).toBeDefined();
    expect((await result(await mcp("initialize", {}))).instructions).toMatch(/signed in to MulmoGames with X/);
    // With no token a game is checked as ever.
    expect((await result(await mcp("tools/call", { name: "check_game", arguments: bundle() }))).isError).toBeUndefined();
  });

  test("sharing with nobody signed in tells the host to sign them in; with a token the game is theirs, at their address", async () => {
    const asked = await result(await mcp("tools/call", { name: "share_game", arguments: bundle() }));
    expect(asked.isError).toBe(true);
    expect(asked._meta["mcp/www_authenticate"]).toEqual([
      `Bearer resource_metadata="${SITE}/.well-known/oauth-protected-resource", scope="${SCOPE}", error="insufficient_scope", error_description="Sign in to MulmoGames with X to share this game"`,
    ]);
    // A picture attached is kept here too, so it is somebody's in the same way: nobody attaches one.
    const picture = { name: "upload_image", arguments: { image: { download_url: "https://files.oaiusercontent.com/a.png" } } };
    const attached = await result(await mcp("tools/call", picture));
    expect(attached.isError).toBe(true);
    expect(attached.content[0].text).toMatch(/Not attached yet: the user needs to sign in/);
    expect(attached._meta["mcp/www_authenticate"]).toEqual([
      `Bearer resource_metadata="${SITE}/.well-known/oauth-protected-resource", scope="${SCOPE}", error="insufficient_scope", error_description="Sign in to MulmoGames with X to attach a picture"`,
    ]);
    // Somebody signed in is let through to the pictures (this site of the test keeps none: it says that, not "sign in").
    const let_ = await result(await mcp("tools/call", picture, await tokenFor()));
    expect(let_.content[0].text).toMatch(/Image uploads are not set up on this site yet/);
    expect(let_._meta).toBeUndefined();

    const token = await tokenFor();
    // A key sent along says nothing: who shares is who signed in.
    const shared = await result(await mcp("tools/call", { name: "share_game", arguments: { ...bundle(), key: "k".repeat(32), name: "Somebody Else" } }, token));
    expect(shared.isError).toBeUndefined();
    expect(shared.structuredContent).toMatchObject({
      shared: true,
      author: "@Sato_K",
      address: expect.stringMatching(/^https:\/\/example\.test\/games\/Sato_K\/[A-Za-z0-9]{12}$/),
    });
    expect(shared.content[0].text).not.toMatch(/key/i);

    // A draft saved by play_game while signed in is owned by that user: they can share it by id alone, and nobody else can.
    const played = await result(await mcp("tools/call", { name: "play_game", arguments: bundle() }, token));
    const draft = played.structuredContent.draft as string;
    expect(draft).toMatch(/^[A-Za-z0-9]{12}$/);
    // (Nobody signed in is shown a game as ever, and nothing is kept of it: only somebody known writes here.)
    const before = (await env.GAMES!.list({ prefix: "draft:" })).keys.length;
    const unknown = await result(await mcp("tools/call", { name: "play_game", arguments: bundle() }));
    expect(unknown.isError).toBeUndefined();
    expect(unknown.structuredContent.draft).toBeUndefined();
    expect((await env.GAMES!.list({ prefix: "draft:" })).keys).toHaveLength(before);
    const anonPlay = await result(await mcp("tools/call", { name: "play_game", arguments: { draft } }));
    expect(anonPlay.isError).toBe(true);
    expect(anonPlay.content[0].text).toContain("belongs to another account");
    // Shared again as it is, it would be a second work beside the first: the assistant is told to ask which is meant.
    const first = shared.structuredContent.id as string;
    const asks = await result(await mcp("tools/call", { name: "share_game", arguments: { draft } }, token));
    expect(asks.isError).toBe(true);
    expect(asks.content[0].text).toMatch(/^Not shared yet: the user already shared a work this may be a newer writing of — "Lantern Keeper" \(id /);
    expect(asks.content[0].text).toContain(`add \`update: "${first}"\``);
    expect(asks.content[0].text).toContain("add `fresh: true`");
    expect((await env.GAMES!.list({ prefix: "g:" })).keys).toHaveLength(1);
    // A separate work, said to be one.
    const byDraft = await result(await mcp("tools/call", { name: "share_game", arguments: { draft, fresh: true } }, token));
    expect(byDraft.isError).toBeUndefined();
    expect(byDraft.structuredContent).toMatchObject({ shared: true, author: "@Sato_K" });
    expect(byDraft.structuredContent.id).not.toBe(first);
    // An update: the first work, at its address.
    const updated = await result(
      await mcp("tools/call", { name: "share_game", arguments: { draft, update: `${shared.structuredContent.address}?lang=ja` } }, token),
    );
    expect(updated.isError).toBeUndefined();
    expect(updated.structuredContent).toMatchObject({ shared: true, id: first, address: shared.structuredContent.address });
    expect(updated.content[0].text).toMatch(
      /^"Lantern Keeper" is updated at https:\/\/example\.test\/games\/Sato_K\/[A-Za-z0-9]{12} — the same address as before/,
    );
    expect((await env.GAMES!.list({ prefix: "g:" })).keys).toHaveLength(2);
    // One the keepers picked: the user is asked first, and then it is off the lists.
    db.raw.prepare("UPDATE game_stats SET picked_at = ? WHERE game_id = ?").run(new Date(NOW).toISOString(), first);
    const picked = await result(await mcp("tools/call", { name: "share_game", arguments: { draft, update: first } }, token));
    expect(picked.isError).toBe(true);
    expect(picked.content[0].text).toMatch(/^Not updated yet: this work is on the site's lists.*`unlist: true`/);
    const unlisted = await result(await mcp("tools/call", { name: "share_game", arguments: { draft, update: first, unlist: true } }, token));
    expect(unlisted.isError).toBeUndefined();
    expect(unlisted.content[0].text).toContain("It is off the site's lists until a keeper has looked at it again.");
    expect(db.raw.prepare("SELECT picked_at, repick FROM game_stats WHERE game_id = ?").get(first)).toEqual({ picked_at: null, repick: 1 });
    // Somebody else's work is not theirs to update.
    const others = await result(await mcp("tools/call", { name: "share_game", arguments: { draft, update: "NoSuchGame12" } }, token));
    expect(others.isError).toBe(true);
    expect(others.content[0].text).toMatch(/^The game was not updated: there is no work at that id/);
    expect(shared.content[0].text).toContain(`${SITE}/make`);
    const kept = JSON.parse((await env.GAMES!.get(`g:${shared.structuredContent.id}`))!) as { owner: string };
    expect(kept.owner).toBe("u:sato000000000001");
  });

  test("a token that is not ours, or past its time, is told so, so that the host gets another; somebody set aside shares nothing", async () => {
    for (const not of ["mgo_" + "x".repeat(48), "k".repeat(32)]) {
      const refused = await mcp("tools/list", {}, not);
      expect(refused.status).toBe(401);
      expect(refused.headers.get("www-authenticate")).toBe(
        `Bearer resource_metadata="${SITE}/.well-known/oauth-protected-resource", scope="${SCOPE}", error="invalid_token", error_description="The access token is not known here or has expired"`,
      );
      expect(refused.headers.get("access-control-expose-headers")).toContain("www-authenticate");
    }
    const token = await tokenFor();
    expect((await mcp("tools/list", {}, token)).status).toBe(200);
    // Good at the MCP server it was got for alone: another address that keeps the same tables turns it away, and
    // a code got at one address is not traded at another.
    const elsewhere = await serve(
      new Request("https://another.test/mcp", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
      }),
      env,
    );
    expect(elsewhere.status).toBe(401);
    const { client, code } = await allowed();
    const traded = await oauth(
      new Request("https://another.test/oauth/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "authorization_code", code, client_id: client, redirect_uri: HOST, code_verifier: VERIFIER }).toString(),
      }),
      env,
    );
    expect(((await traded!.json()) as { error: string }).error).toBe("invalid_grant");
    db.raw.exec("UPDATE users SET blocked = 1");
    const blocked = await result(await mcp("tools/call", { name: "share_game", arguments: bundle() }, token));
    expect(blocked.isError).toBe(true);
    expect(blocked.content[0].text).toContain("this account cannot share games here");
    // Nor attach a picture: what is kept here is not theirs to add to.
    const picture = await result(
      await mcp("tools/call", { name: "upload_image", arguments: { image: { download_url: "https://files.oaiusercontent.com/a.png" } } }, token),
    );
    expect(picture.isError).toBe(true);
    expect(picture.content[0].text).toContain("this account cannot attach pictures here");
    db.raw.exec("UPDATE users SET blocked = 0");
    later(TOKEN_SECONDS + 1);
    expect((await mcp("tools/list", {}, token)).status).toBe(401);
  });
});
