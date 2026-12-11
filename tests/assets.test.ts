// Image asset lifecycle & security tests: SSRF allowlist, magic-byte validation, size limits,
// draft->game promotion only for referenced sheets, short-lived HMAC signed URLs, and takeDown cleanup.
import { describe, expect, test } from "vitest";
import { handle, type Env, type Store } from "../share/api.ts";
import {
  MOST_ASSET_BYTES,
  coverKept,
  coverOf,
  detectImage,
  promoteAssets,
  referencedAssets,
  serveAsset,
  signAssetUrls,
  signPreviewUrls,
  uploadFromUrl,
  type Bucket,
  type BucketObject,
} from "../share/assets.ts";
import { serve } from "../share/mcp.ts";
import { game, levels } from "./helpers.ts";

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 1]);
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
const WEBP_BYTES = new Uint8Array([0x52, 0x49, 0x46, 0x46, 20, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
const SVG_BYTES = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

function memoryBucket(): { bucket: Bucket; keys: () => string[] } {
  const map = new Map<string, { data: Uint8Array; contentType?: string }>();
  const bucket: Bucket = {
    async get(key): Promise<BucketObject | null> {
      const entry = map.get(key);
      if (!entry) return null;
      return {
        size: entry.data.byteLength,
        httpMetadata: { contentType: entry.contentType },
        async arrayBuffer() {
          return entry.data.slice().buffer;
        },
      };
    },
    async put(key, value, options) {
      const data = value instanceof Uint8Array ? value.slice() : new Uint8Array(value.slice(0));
      map.set(key, { data, contentType: options?.httpMetadata?.contentType });
    },
    async delete(key) {
      for (const k of Array.isArray(key) ? key : [key]) map.delete(k);
    },
  };
  return { bucket, keys: () => [...map.keys()].sort() };
}

function memoryStore(): Store {
  const kept = new Map<string, string>();
  return {
    get: async (key) => kept.get(key) ?? null,
    put: async (key, value) => void kept.set(key, value),
    delete: async (key) => void kept.delete(key),
    list: async ({ prefix }) => ({ keys: [...kept.keys()].filter((name) => name.startsWith(prefix)).map((name) => ({ name })) }),
  };
}

describe("image asset validation and SSRF protection", () => {
  test("detects PNG, JPEG, and WebP magic bytes and rejects SVG/HTML", () => {
    expect(detectImage(PNG_BYTES)).toBe("image/png");
    expect(detectImage(JPEG_BYTES)).toBe("image/jpeg");
    expect(detectImage(WEBP_BYTES)).toBe("image/webp");
    expect(detectImage(SVG_BYTES)).toBeNull();
  });

  test("rejects non-oaiusercontent hosts, private IPs, HTTP, SVG, and oversized files", async () => {
    const { bucket } = memoryBucket();
    const okFetch = async () => new Response(PNG_BYTES, { status: 200 });

    expect(await uploadFromUrl(bucket, "http://files.oaiusercontent.com/a.png", okFetch)).toMatch(/must use https/);
    expect(await uploadFromUrl(bucket, "https://evil.example/a.png", okFetch)).toMatch(/not allowed/);
    expect(await uploadFromUrl(bucket, "https://127.0.0.1/a.png", okFetch)).toMatch(/not allowed/);
    expect(await uploadFromUrl(bucket, "https://169.254.169.254/latest/meta-data", okFetch)).toMatch(/not allowed/);

    const svgFetch = async () => new Response(SVG_BYTES, { status: 200, headers: { "content-type": "image/png" } });
    expect(await uploadFromUrl(bucket, "https://sdmntpreastus3.oaiusercontent.com/x.png", svgFetch)).toMatch(/PNG, JPEG, or WebP/);

    const hugeFetch = async () => new Response(new Uint8Array(MOST_ASSET_BYTES + 1), { status: 200 });
    expect(await uploadFromUrl(bucket, "https://sdmntpreastus3.oaiusercontent.com/big.png", hugeFetch)).toMatch(/1 MB/);
  });

  test("stores valid image from *.oaiusercontent.com into draft/ and signs short-lived URLs", async () => {
    const { bucket, keys } = memoryBucket();
    const jpegFetch = async () => new Response(JPEG_BYTES, { status: 200, headers: { "content-type": "image/jpeg" } });
    const uploaded = await uploadFromUrl(bucket, "https://sdmntpreastus3.oaiusercontent.com/harbor.jpg", jpegFetch);
    expect(typeof uploaded).toBe("object");
    if (typeof uploaded === "string") return;

    expect(uploaded.asset).toMatch(/^asset:[A-Za-z0-9]{12}$/);
    expect(uploaded.contentType).toBe("image/jpeg");
    expect(keys()).toEqual([`draft/${uploaded.id}`]);

    const secret = "test-secret-key";
    const now = 1_700_000_000;
    const signed = await signAssetUrls("https://games.example", secret, "draft", [uploaded.id], now);
    const url = signed[uploaded.asset]!;
    const parts = new URL(url).pathname.replace(/^\/api\/?/, "").split("/");

    // Valid signature within TTL succeeds with safe headers.
    const ok = await serveAsset(new Request(url), bucket, secret, parts, now + 60);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("image/jpeg");
    expect(ok.headers.get("x-content-type-options")).toBe("nosniff");
    expect(ok.headers.get("x-robots-tag")).toBe("noindex");

    // Expired link or tampered signature is rejected with 403.
    const expired = await serveAsset(new Request(url), bucket, secret, parts, now + 3700);
    expect(expired.status).toBe(403);
    const tampered = await serveAsset(new Request(`${url}0`), bucket, secret, parts, now + 60);
    expect(tampered.status).toBe(403);
  });
});

describe("game sharing promotes only referenced assets and cleans them up on takeDown", () => {
  test("promotes referenced asset:<id>, ignores unreferenced sheets, serves signed URLs, and deletes on takeDown", async () => {
    const { bucket, keys } = memoryBucket();
    const store = memoryStore();
    const env: Env = { GAMES: store, ASSETS_BUCKET: bucket, ASSET_SECRET: "secret-123", SHARE_WITHOUT_SIGN_IN: "1" };

    const used = await uploadFromUrl(bucket, "https://cdn.oaiusercontent.com/a.png", async () => new Response(PNG_BYTES, { status: 200 }));
    const unused = await uploadFromUrl(bucket, "https://cdn.oaiusercontent.com/b.png", async () => new Response(PNG_BYTES, { status: 200 }));
    if (typeof used === "string" || typeof unused === "string") throw new Error("upload failed");

    const doc = JSON.parse(JSON.stringify(game("lantern-keeper")));
    const firstSheet = Object.keys(doc.assets.sheets)[0]!;
    doc.assets.sheets[firstSheet] = { src: used.asset, cell: 64 };
    doc.assets.sheets.orphan = { src: unused.asset, cell: 64 };

    expect(referencedAssets(doc)).toEqual([used.id]);
    // A sheet referenced only inside a level's scene override is also collected.
    expect(referencedAssets(doc, [{ scene: { ground: { texture: { sheet: "orphan" } } } }])).toEqual([used.id, unused.id]);

    const sharedRes = await handle(
      new Request("https://games.example/api/games", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ game: doc, levels: levels(game("lantern-keeper")).slice(0, 1) }),
      }),
      env,
    );
    expect(sharedRes.status).toBe(201);
    const sharedBody = (await sharedRes.json()) as { id: string; key: string; assets: Record<string, string> };
    expect(Object.keys(sharedBody.assets)).toEqual([used.asset]);
    expect(keys()).toContain(`games/${sharedBody.id}/${used.id}`);
    expect(keys()).not.toContain(`games/${sharedBody.id}/${unused.id}`);

    // Signed URL from GET /api/games/<id> serves the promoted PNG.
    const fetchedGame = await handle(new Request(`https://games.example/api/games/${sharedBody.id}`), env);
    const fetchedBody = (await fetchedGame.json()) as { assets: Record<string, string> };
    const assetRes = await handle(new Request(fetchedBody.assets[used.asset]!), env);
    expect(assetRes.status).toBe(200);
    expect(assetRes.headers.get("content-type")).toBe("image/png");

    // Taking the game down removes its promoted R2 objects too.
    const down = await handle(
      new Request(`https://games.example/api/games/${sharedBody.id}`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${sharedBody.key}` },
      }),
      env,
    );
    expect(down.status).toBe(200);
    expect(keys()).not.toContain(`games/${sharedBody.id}/${used.id}`);
  });

  test("an update keeps the pictures the work still uses, though their drafts are gone, and drops the ones it left", async () => {
    const { bucket, keys } = memoryBucket();
    const env: Env = { GAMES: memoryStore(), ASSETS_BUCKET: bucket, ASSET_SECRET: "secret-123", SHARE_WITHOUT_SIGN_IN: "1" };
    const png: typeof fetch = async () => new Response(PNG_BYTES, { status: 200 });
    const first = await uploadFromUrl(bucket, "https://cdn.oaiusercontent.com/a.png", png);
    const second = await uploadFromUrl(bucket, "https://cdn.oaiusercontent.com/b.png", png);
    if (typeof first === "string" || typeof second === "string") throw new Error("upload failed");
    // The game's one sheet, and — given a second picture — a card of its own, named as the cover.
    const withSheets = (sprites: string, card?: string) => {
      const doc = JSON.parse(JSON.stringify(game("lantern-keeper")));
      doc.assets.sheets.sprites = { src: sprites, cell: 64 };
      if (card) doc.assets.sheets.card = { src: card, grid: [1, 1] };
      return { game: doc, levels: levels(game("lantern-keeper")).slice(0, 1), ...(card ? { cover: "card" } : {}) };
    };
    const send = async (body: unknown, key?: string) => {
      const answer = await handle(
        new Request("https://games.example/api/games", {
          method: "POST",
          headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) },
          body: JSON.stringify(body),
        }),
        env,
      );
      return { status: answer.status, body: (await answer.json()) as { id: string; key: string; error?: string } };
    };
    const shared = await send(withSheets(first.asset));
    expect(shared.status).toBe(201);
    const { id, key } = shared.body;
    // A day on: the draft of the first picture is gone, and the work is updated with a second beside it.
    await bucket.delete(`draft/${first.id}`);
    expect((await send({ ...withSheets(first.asset, second.asset), update: id }, key)).status).toBe(200);
    expect(keys()).toEqual(expect.arrayContaining([`games/${id}/${first.id}`, `games/${id}/${second.id}`]));
    // Updated to use the second alone, the first is still there for a page that read the work a moment before —
    // and gone with the update after that.
    expect((await send({ ...withSheets(second.asset), update: id }, key)).status).toBe(200);
    expect(keys()).toEqual(expect.arrayContaining([`games/${id}/${first.id}`, `games/${id}/${second.id}`]));
    expect((await send({ ...withSheets(second.asset), update: id }, key)).status).toBe(200);
    expect(keys()).toContain(`games/${id}/${second.id}`);
    expect(keys()).not.toContain(`games/${id}/${first.id}`);
    // Whoever holds no key of it updates nothing.
    expect((await send({ ...withSheets(second.asset), update: id })).status).toBe(403);
    // Taken down, nothing of it is kept: what it uses and what its last update left.
    const third = await uploadFromUrl(bucket, "https://cdn.oaiusercontent.com/c.png", png);
    if (typeof third === "string") throw new Error("upload failed");
    expect((await send({ ...withSheets(third.asset), update: id }, key)).status).toBe(200);
    expect(keys()).toEqual(expect.arrayContaining([`games/${id}/${second.id}`, `games/${id}/${third.id}`]));
    await handle(new Request(`https://games.example/api/games/${id}`, { method: "DELETE", headers: { authorization: `Bearer ${key}` } }), env);
    expect(keys().filter((name) => name.startsWith("games/"))).toEqual([]);
  });

  test("rejects promoting missing or expired draft assets", async () => {
    const { bucket } = memoryBucket();
    expect(await promoteAssets(bucket, "Game12345678", ["Missing12345"])).toMatch(/not found or has expired/);
  });

  test("resolves parent-game assets when previewing a remix after draft expiry", async () => {
    const { bucket } = memoryBucket();
    const okFetch: typeof fetch = async () => new Response(PNG_BYTES, { status: 200, headers: { "content-type": "image/png" } });
    const uploaded = await uploadFromUrl(bucket, "https://sdmntpreastus3.oaiusercontent.com/files/remix.png", okFetch);
    expect(typeof uploaded).toBe("object");
    if (typeof uploaded === "string") return;

    const promoted = await promoteAssets(bucket, "Parent123456", [uploaded.id]);
    expect(promoted).toEqual([uploaded.id]);
    // Simulate 24h draft expiry
    await bucket.delete(`draft/${uploaded.id}`);

    const withoutParent = await signPreviewUrls(bucket, "https://games.example", "sec", [uploaded.id], undefined, 2000);
    expect(withoutParent).toEqual({});

    const withParent = await signPreviewUrls(bucket, "https://games.example", "sec", [uploaded.id], "Parent123456", 2000);
    expect(withParent[uploaded.asset]).toContain(`/api/assets/g/Parent123456/${uploaded.id}`);
    const served = await serveAsset(new Request(withParent[uploaded.asset]!), bucket, "sec", ["assets", "g", "Parent123456", uploaded.id], 2000);
    expect(served.status).toBe(200);
  });
});

describe("a game is not shown with pictures that are not here", () => {
  test("play_game names the references it cannot find, and shows the game once they are right", async () => {
    const { bucket } = memoryBucket();
    const env = {
      GAMES: memoryStore(),
      ASSETS_BUCKET: bucket,
      ASSET_SECRET: "secret-123",
      SHARE_WITHOUT_SIGN_IN: "1",
      guide: async () => "",
      view: async () => "",
    };
    const used = await uploadFromUrl(bucket, "https://cdn.oaiusercontent.com/a.png", async () => new Response(PNG_BYTES, { status: 200 }));
    if (typeof used === "string") throw new Error("upload failed");
    const play = async (src: string) => {
      const doc = JSON.parse(JSON.stringify(game("lantern-keeper")));
      doc.assets.sheets[Object.keys(doc.assets.sheets)[0]!] = { src, cell: 64 };
      const body = {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "play_game", arguments: { game: doc, levels: levels(game("lantern-keeper")).slice(0, 1) } },
      };
      const answer = await serve(new Request("https://games.example/mcp", { method: "POST", body: JSON.stringify(body) }), env);
      return ((await answer.json()) as { result: { isError?: boolean; content: { text: string }[]; _meta?: { play?: { assets?: Record<string, string> } } } })
        .result;
    };
    const lost = await play("asset:Nowhere12345");
    expect(lost.isError).toBe(true);
    expect(lost.content[0]!.text).toMatch(
      /not shown: 1 of the 1 pictures it refers to is not here — "asset:Nowhere12345"\..*Do not replace them with drawn pictures/,
    );
    const shown = await play(used.asset);
    expect(shown.isError).toBeUndefined();
    expect(Object.keys(shown._meta!.play!.assets!)).toEqual([used.asset]);
    expect(shown.content[0]!.text).toMatch(/call play_game again with the same game/);
  });
});

describe("a cover: the one picture that stands for a shared game", () => {
  test("named by its maker or the first whole picture the game uses, served at an address that does not run out, gone with the game", async () => {
    const { bucket, keys } = memoryBucket();
    const store = memoryStore();
    const env: Env = { GAMES: store, ASSETS_BUCKET: bucket, ASSET_SECRET: "secret-123", SHARE_WITHOUT_SIGN_IN: "1" };
    const attach = async (name: string) => {
      const made = await uploadFromUrl(bucket, `https://cdn.oaiusercontent.com/${name}.png`, async () => new Response(PNG_BYTES, { status: 200 }));
      if (typeof made === "string") throw new Error(made);
      return made;
    };
    const faces = await attach("faces");
    const title = await attach("title");
    const doc = JSON.parse(JSON.stringify(game("lantern-keeper")));
    const used = Object.keys(doc.assets.sheets)[0]!;
    // What the game shows is a sheet of cells; a picture made for the card is shown by nothing in the game.
    doc.assets.sheets[used] = { src: faces.asset, grid: [2, 2] };
    doc.assets.sheets.card = { src: title.asset, grid: [1, 1] };
    const lvls = levels(game("lantern-keeper")).slice(0, 1);
    const share = async (cover?: unknown, document: unknown = doc) => {
      const response = await handle(
        new Request("https://games.example/api/games", {
          method: "POST",
          body: JSON.stringify({ game: document, levels: lvls, ...(cover === undefined ? {} : { cover }) }),
        }),
        env,
      );
      return { status: response.status, body: (await response.json()) as { id: string; key: string; cover?: string; field?: string; error?: string } };
    };
    const coverAt = (id: string) => handle(new Request(`https://games.example/api/games/${id}/cover`), env);

    // None named: a sheet cut into cells is never taken by itself, and a picture nothing shows is not looked at.
    expect(coverOf(doc, lvls)).toEqual({});
    const plain = await share();
    expect(plain.status).toBe(201);
    expect(plain.body.cover).toBeUndefined();
    expect((await coverAt(plain.body.id)).status).toBe(404);
    expect(keys()).not.toContain(`games/${plain.body.id}/${title.id}`);

    // Named: kept though the game shows it nowhere, and served to anybody, to be kept a day.
    const named = await share("card");
    expect(named.body.cover).toBe(`/api/games/${named.body.id}/cover`);
    expect(keys()).toContain(`games/${named.body.id}/${title.id}`);
    const picture = await coverAt(named.body.id);
    expect(picture.status).toBe(200);
    expect(picture.headers.get("content-type")).toBe("image/png");
    expect(picture.headers.get("cache-control")).toBe("public, max-age=86400");
    expect(new Uint8Array(await picture.arrayBuffer())).toEqual(PNG_BYTES);
    // (The addresses a play gets are still signed, and still run out.)
    expect((await handle(new Request(`https://games.example/api/assets/g/${named.body.id}/${title.id}`), env)).status).toBe(403);

    // A name that is no whole picture is said to be none, with the ones that are.
    expect(await share(used)).toMatchObject({ status: 400, body: { field: "cover", error: expect.stringContaining("one of: card") } });
    expect(await share("nothing")).toMatchObject({ status: 400, body: { field: "cover" } });
    expect(await share(7)).toMatchObject({ status: 400, body: { field: "cover" } });

    // The first whole picture the game itself uses is its cover with nothing said.
    const whole = JSON.parse(JSON.stringify(doc));
    whole.assets.sheets[used] = { src: faces.asset, grid: [1, 1] };
    expect(coverOf(whole, lvls)).toEqual({ id: faces.id });
    whole.assets.sheets[used] = { src: faces.asset, grid: [1, 1], cutout: true };
    expect(coverOf(whole, lvls)).toEqual({});

    // A game shared before covers were written down has the one found in it now — where the picture is its own.
    whole.assets.sheets[used] = { src: faces.asset, grid: [1, 1] };
    expect(coverKept({ game: whole, levels: lvls, assets: [faces.id] })).toBe(faces.id);
    expect(coverKept({ game: whole, levels: lvls, assets: [faces.id], cover: title.id })).toBe(title.id);
    expect(coverKept({ game: whole, levels: lvls })).toBeUndefined();
    expect(coverKept({ game: doc, levels: lvls, assets: [faces.id] })).toBeUndefined();

    // Taken down, its cover is gone with it.
    await handle(
      new Request(`https://games.example/api/games/${named.body.id}`, { method: "DELETE", headers: { authorization: `Bearer ${named.body.key}` } }),
      env,
    );
    expect((await coverAt(named.body.id)).status).toBe(404);
    expect(keys()).not.toContain(`games/${named.body.id}/${title.id}`);
  });
});
