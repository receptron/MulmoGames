// Image assets for shared & MCP games (Cloudflare R2): generated scenes, character portraits, and sprite sheets.
// To prevent abuse as a generic image host:
// 1) upload_image stores into a 24h-TTL draft/ prefix and only accepts PNG/JPEG/WebP from *.oaiusercontent.com;
// 2) share_game promotes only asset:<id> entries actually referenced by a validated game's sheets;
// 3) takeDown deletes all R2 objects owned by that game;
// 4) GET /api/assets/... requires a 10-minute HMAC-SHA256 signature minted when the game is loaded.
import { drawn, refused } from "./api.ts";

/** The part of a Cloudflare R2 bucket this needs. */
export type BucketObject = {
  arrayBuffer(): Promise<ArrayBuffer>;
  size: number;
  httpMetadata?: { contentType?: string };
};
export type Bucket = {
  get(key: string): Promise<BucketObject | null>;
  put(key: string, value: ArrayBuffer | Uint8Array, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  delete(key: string | string[]): Promise<void>;
};

export const MOST_ASSET_BYTES = 1_048_576;
export const MOST_GAME_ASSETS = 12;
export const MOST_GAME_ASSET_BYTES = 6 * 1_048_576;
export const SIGN_TTL_SECONDS = 3600;
export const MOST_UPLOADS_A_DAY = 60;

export const ASSET_REF = /^asset:([A-Za-z0-9]{12})$/;
const ALLOWED_HOST = /(^|\.)oaiusercontent\.com$/;

export type ImageMime = "image/png" | "image/jpeg" | "image/webp";

/** Identifies PNG, JPEG, or WebP from magic bytes; rejects SVG, HTML, and all other formats. */
export function detectImage(bytes: Uint8Array): ImageMime | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  )
    return "image/webp";
  return null;
}

function isBlockedHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  return (
    h === "localhost" ||
    h.endsWith(".local") ||
    h.endsWith(".internal") ||
    /^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) ||
    h === "::1" ||
    h.startsWith("fc") ||
    h.startsWith("fd") ||
    h.startsWith("fe80:")
  );
}

/** Reads up to `limit` bytes from a fetch Response; returns null if the stream exceeds `limit`. */
async function readBounded(response: Response, limit: number): Promise<Uint8Array | null> {
  const headerLen = Number(response.headers.get("content-length") ?? "0");
  if (Number.isFinite(headerLen) && headerLen > limit) return null;
  if (!response.body) {
    const buf = new Uint8Array(await response.arrayBuffer());
    return buf.byteLength <= limit ? buf : null;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}

export type UploadedAsset = { asset: string; id: string; contentType: ImageMime; bytes: number };

/** Fetches an image from an allowed ChatGPT download URL, validates its magic bytes and size, and keeps it in draft/. */
export async function uploadFromUrl(bucket: Bucket, rawUrl: string, fetcher: typeof fetch = fetch): Promise<UploadedAsset | string> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return "image download_url is not a valid URL";
  }
  if (parsed.protocol !== "https:") return "image download_url must use https";
  if (isBlockedHost(parsed.hostname) || !ALLOWED_HOST.test(parsed.hostname.toLowerCase()))
    return `image host "${parsed.hostname}" is not allowed (only *.oaiusercontent.com is accepted)`;

  let response: Response;
  try {
    response = await fetcher(parsed.toString(), { signal: AbortSignal.timeout(8000) });
  } catch (error) {
    return `could not fetch image: ${error instanceof Error ? error.message : String(error)}`;
  }
  if (!response.ok) return `image download returned HTTP ${response.status}`;
  const bytes = await readBounded(response, MOST_ASSET_BYTES);
  if (!bytes) return `image is larger than the ${MOST_ASSET_BYTES} byte limit (1 MB)`;
  const contentType = detectImage(bytes);
  if (!contentType) return "image must be a valid PNG, JPEG, or WebP file (SVG and other formats are not allowed)";

  const id = drawn(12);
  await bucket.put(`draft/${id}`, bytes, { httpMetadata: { contentType } });
  return { asset: `asset:${id}`, id, contentType, bytes: bytes.byteLength };
}

/**
 * Returns the deduplicated asset IDs from `game.assets.sheets.*.src` that are actually referenced
 * by a sprite, portrait, or scene texture (`"sheet":"<name>"`) anywhere in the game or its levels.
 */
export function referencedAssets(game: unknown, levels: unknown = []): string[] {
  const sheets = (game as { assets?: { sheets?: Record<string, { src?: unknown }> } } | null)?.assets?.sheets;
  if (!sheets || typeof sheets !== "object") return [];
  const written = JSON.stringify([game, levels]);
  const ids = new Set<string>();
  for (const [name, sheet] of Object.entries(sheets)) {
    if (!sheet || typeof sheet.src !== "string") continue;
    const match = ASSET_REF.exec(sheet.src);
    if (!match) continue;
    if (written.includes(`"sheet":${JSON.stringify(name)}`)) ids.add(match[1]!);
  }
  return [...ids];
}

type Sheet = { src?: unknown; cell?: unknown; grid?: unknown; cutout?: unknown };
/** One whole picture: not cut into cells, and not a figure cut out of its ground. */
const whole = (sheet: Sheet): boolean =>
  sheet.cell === undefined && (sheet.grid === undefined || (Array.isArray(sheet.grid) && sheet.grid[0] === 1 && sheet.grid[1] === 1)) && sheet.cutout !== true;

/**
 * The picture that stands for a game on a card and in a list (PLAY_MAKE_SHARE_PLAN.md, 3.6): the attached picture of
 * the sheet its maker names, or — none named — of the first sheet the game uses that is one whole picture. A sheet of
 * faces, of foes on a plain ground or of a walking figure is never taken by itself, and cannot be named: a quarter of
 * it would be cut into a card. Gives the picture's id, nothing where there is none, or what is wrong with the name.
 */
export function coverOf(game: unknown, levels: unknown, asked?: unknown): { id?: string } | { problem: string } {
  const sheets = (game as { assets?: { sheets?: Record<string, Sheet> } } | null)?.assets?.sheets;
  const idOf = (sheet: Sheet | undefined): string | undefined => (typeof sheet?.src === "string" ? ASSET_REF.exec(sheet.src)?.[1] : undefined);
  if (asked !== undefined && asked !== null && asked !== "") {
    const sheet = typeof asked === "string" && sheets && Object.hasOwn(sheets, asked) ? sheets[asked] : undefined;
    const names = sheets ? Object.keys(sheets).filter((name) => idOf(sheets[name]) && whole(sheets[name]!)) : [];
    const can =
      names.length > 0 ? `one of: ${names.join(", ")}` : "there is none in this game: attach one with upload_image and give it a sheet with `grid: [1, 1]`";
    if (!sheet || !idOf(sheet)) return { problem: `"cover" names a sheet in assets.sheets whose src is an attached picture ("asset:…") — ${can}` };
    if (!whole(sheet)) return { problem: `"cover" is one whole picture: a sheet with grid [1, 1] and no cutout, not one cut into cells — ${can}` };
    return { id: idOf(sheet)! };
  }
  if (!sheets || typeof sheets !== "object") return {};
  const used = new Set(referencedAssets(game, levels));
  for (const sheet of Object.values(sheets)) {
    const id = idOf(sheet);
    if (id && used.has(id) && whole(sheet)) return { id };
  }
  return {};
}

/**
 * The cover of a game as it is kept: the one written down when it was shared, or — a game shared before covers were
 * written down — the one `coverOf` finds in it now, where that picture is among the game's own.
 */
export function coverKept(shared: { game: unknown; levels: unknown; cover?: string; assets?: string[] }): string | undefined {
  if (shared.cover) return shared.cover;
  const found = coverOf(shared.game, shared.levels);
  return "id" in found && found.id && shared.assets?.includes(found.id) ? found.id : undefined;
}

/** Serves GET /api/games/<gameId>/cover: the one picture that stands for a shared game, for anybody (a card on X asks days later). */
export async function serveCover(bucket: Bucket | undefined, gameId: string, cover: string | undefined): Promise<Response> {
  const obj = bucket && cover && /^[A-Za-z0-9]{12}$/.test(cover) ? await bucket.get(`games/${gameId}/${cover}`) : null;
  if (!obj) return refused(404, "this game has no cover picture");
  return new Response(await obj.arrayBuffer(), {
    status: 200,
    headers: {
      "content-type": obj.httpMetadata?.contentType ?? "application/octet-stream",
      "x-content-type-options": "nosniff",
      "cache-control": "public, max-age=86400",
      "cross-origin-resource-policy": "cross-origin",
      "access-control-allow-origin": "*",
      "x-robots-tag": "noindex",
    },
  });
}

/**
 * Promotes referenced assets from draft/ (or a game they are already kept for: the one remixed, the one updated)
 * into games/<gameId>/<id>.
 */
export async function promoteAssets(bucket: Bucket, gameId: string, assetIds: string[], ...parents: (string | undefined)[]): Promise<string[] | string> {
  if (assetIds.length === 0) return [];
  if (assetIds.length > MOST_GAME_ASSETS) return `a shared game may include at most ${MOST_GAME_ASSETS} images; this one references ${assetIds.length}`;
  let totalBytes = 0;
  const loaded: { id: string; bytes: ArrayBuffer; contentType: string }[] = [];
  for (const id of assetIds) {
    let obj = await bucket.get(`draft/${id}`);
    for (const parent of parents) if (!obj && parent) obj = await bucket.get(`games/${parent}/${id}`);
    if (!obj) return `referenced image "asset:${id}" was not found or has expired: upload it again with upload_image`;
    totalBytes += obj.size;
    if (totalBytes > MOST_GAME_ASSET_BYTES) return `all images together are at most ${MOST_GAME_ASSET_BYTES} bytes (6 MB)`;
    loaded.push({ id, bytes: await obj.arrayBuffer(), contentType: obj.httpMetadata?.contentType ?? "application/octet-stream" });
  }
  for (const item of loaded) {
    await bucket.put(`games/${gameId}/${item.id}`, item.bytes, { httpMetadata: { contentType: item.contentType } });
  }
  return assetIds;
}

/** Deletes all R2 objects owned by a shared game when it is taken down. */
export async function deleteGameAssets(bucket: Bucket, gameId: string, assetIds: string[] | undefined): Promise<void> {
  if (!assetIds || assetIds.length === 0) return;
  await bucket.delete(assetIds.map((id) => `games/${gameId}/${id}`));
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function sameHex(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i % Math.max(1, b.length));
  return diff === 0;
}

/** Mints short-lived (10 min) signed URLs for a game's referenced `asset:<id>` entries. */
export async function signAssetUrls(
  origin: string,
  secret: string,
  scope: "draft" | `g/${string}`,
  assetIds: string[],
  nowSec = Math.floor(Date.now() / 1000),
): Promise<Record<string, string>> {
  const exp = nowSec + SIGN_TTL_SECONDS;
  const map: Record<string, string> = {};
  for (const id of assetIds) {
    const sig = await hmacHex(secret, `${scope}/${id}:${exp}`);
    map[`asset:${id}`] = `${origin}/api/assets/${scope}/${id}?exp=${exp}&sig=${sig}`;
  }
  return map;
}

/** Resolves draft or parent-game signed URLs for previewing a game in play_game before it is shared. */
export async function signPreviewUrls(
  bucket: Bucket,
  origin: string,
  secret: string,
  assetIds: string[],
  fromGameId?: string,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<Record<string, string>> {
  const draftIds: string[] = [];
  const parentIds: string[] = [];
  const safeFrom = fromGameId && /^[A-Za-z0-9_-]+$/.test(fromGameId) ? fromGameId : undefined;
  for (const id of assetIds) {
    if (await bucket.get(`draft/${id}`)) draftIds.push(id);
    else if (safeFrom && (await bucket.get(`games/${safeFrom}/${id}`))) parentIds.push(id);
  }
  const [draftUrls, parentUrls] = await Promise.all([
    draftIds.length > 0 ? signAssetUrls(origin, secret, "draft", draftIds, nowSec) : Promise.resolve<Record<string, string>>({}),
    parentIds.length > 0 && safeFrom ? signAssetUrls(origin, secret, `g/${safeFrom}`, parentIds, nowSec) : Promise.resolve<Record<string, string>>({}),
  ]);
  return { ...parentUrls, ...draftUrls };
}

/** Serves GET /api/assets/draft/<id> or GET /api/assets/g/<gameId>/<id> after checking HMAC signature and expiry. */
export async function serveAsset(
  request: Request,
  bucket: Bucket | undefined,
  secret: string | undefined,
  parts: string[],
  nowSec = Math.floor(Date.now() / 1000),
): Promise<Response> {
  if (!bucket || !secret) return refused(503, "image assets are not set up on this site yet");
  let scope: string;
  let id: string;
  let r2Key: string;
  if (parts[1] === "draft" && parts.length === 3) {
    id = parts[2]!;
    scope = "draft";
    r2Key = `draft/${id}`;
  } else if (parts[1] === "g" && parts.length === 4) {
    const gameId = parts[2]!;
    id = parts[3]!;
    scope = `g/${gameId}`;
    r2Key = `games/${gameId}/${id}`;
  } else {
    return refused(404, "no such image");
  }
  if (!/^[A-Za-z0-9]{12}$/.test(id)) return refused(400, "invalid image id");

  const url = new URL(request.url);
  const exp = Number(url.searchParams.get("exp") ?? "0");
  const sig = url.searchParams.get("sig") ?? "";
  if (!Number.isInteger(exp) || exp < nowSec || !sig) return refused(403, "image link has expired");
  const expected = await hmacHex(secret, `${scope}/${id}:${exp}`);
  if (!sameHex(sig, expected)) return refused(403, "invalid image signature");

  const obj = await bucket.get(r2Key);
  if (!obj) return refused(404, "image not found");
  return new Response(await obj.arrayBuffer(), {
    status: 200,
    headers: {
      "content-type": obj.httpMetadata?.contentType ?? "application/octet-stream",
      "x-content-type-options": "nosniff",
      "cache-control": `private, max-age=${SIGN_TTL_SECONDS}`,
      "cross-origin-resource-policy": "cross-origin",
      "access-control-allow-origin": "*",
      "x-robots-tag": "noindex",
    },
  });
}
