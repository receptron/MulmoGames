// Standalone page renderer for /p/<id>: serves the player HTML with per-game Open Graph and
// Twitter Card meta tags so shared links show the work's title, creator, and summary on X, LINE,
// Slack and other messengers, while keeping the page unlisted (noindex) and isolated (COOP/COEP).
import { asNow, type Env, type Shared } from "./api.ts";
import { coverKept } from "./assets.ts";

export type OgpEnv = Env & { page: () => Promise<string> };

const escapeHtml = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const summaryOf = (shared: Shared): string => {
  const raw = (shared.game as { description?: unknown } | null)?.description;
  const desc = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
  if (desc) {
    const by = shared.author ? ` — by ${shared.author}` : "";
    return `${desc.slice(0, 160)}${by}`;
  }
  return shared.author
    ? `Play "${shared.title}" by ${shared.author} in your browser — made with MulmoGames.`
    : `Play "${shared.title}" in your browser — made with MulmoGames.`;
};

/** Injects escaped title, Open Graph and Twitter Card tags into the standalone player HTML. */
export function injectOgp(html: string, shared: Shared, url: string): string {
  const title = shared.title.trim() || "A game";
  const ogTitle = shared.author ? `${title} — by ${shared.author}` : title;
  const pageTitle = `${title} — MulmoGames`;
  const description = summaryOf(shared);
  const image = coverKept(shared)
    ? `${new URL(url).origin}/api/games/${shared.id}/cover${shared.updated ? `?v=${Date.parse(shared.updated)}` : ""}`
    : undefined;
  const tags = [
    `    <meta name="description" content="${escapeHtml(description)}" />`,
    `    <meta property="og:type" content="website" />`,
    `    <meta property="og:site_name" content="MulmoGames" />`,
    `    <meta property="og:title" content="${escapeHtml(ogTitle)}" />`,
    `    <meta property="og:description" content="${escapeHtml(description)}" />`,
    `    <meta property="og:url" content="${escapeHtml(url)}" />`,
    // A work with a cover is a card with its picture; the picture has an address of its own that does not run out.
    ...(image ? [`    <meta property="og:image" content="${escapeHtml(image)}" />`, `    <meta name="twitter:image" content="${escapeHtml(image)}" />`] : []),
    `    <meta name="twitter:card" content="${image ? "summary_large_image" : "summary"}" />`,
    `    <meta name="twitter:title" content="${escapeHtml(ogTitle)}" />`,
    `    <meta name="twitter:description" content="${escapeHtml(description)}" />`,
  ].join("\n");
  const withTitle = html.replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(pageTitle)}</title>`);
  return withTitle.includes("</head>") ? withTitle.replace("</head>", () => `${tags}\n  </head>`) : withTitle;
}

const HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "x-robots-tag": "noindex",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-embedder-policy": "require-corp",
};

/**
 * Serves /p/<id> and /games/<handle>/<id> with dynamic OGP tags when the shared game exists, or the base player page
 * otherwise. A game has one address: /games/<handle>/<id> under the handle its maker has now if they were signed in
 * when they shared it, /p/<id> if not — any other way of writing it is sent on to that one (302: the one address follows a handle, so where it leads today may lead back tomorrow), so an address under
 * a handle given up still finds the game, and says whose it is today.
 */
export async function renderPlayPage(request: Request, env: OgpEnv, rawId: string): Promise<Response> {
  const base = await env.page();
  const id = rawId.replace(/[^A-Za-z0-9]/g, "");
  if (!id || !env.GAMES) return new Response(base, { status: 200, headers: HEADERS });
  const kept = await env.GAMES.get(`g:${id}`);
  if (!kept) return new Response(base, { status: 200, headers: HEADERS });
  try {
    const { path, ...shared } = await asNow(env, JSON.parse(kept) as Shared);
    const url = new URL(request.url);
    if (url.pathname !== path)
      return new Response(null, { status: 302, headers: { location: `${path}${url.search}`, "cache-control": "no-store", "x-robots-tag": "noindex" } });
    return new Response(injectOgp(base, shared, `${url.origin}${path}`), { status: 200, headers: HEADERS });
  } catch {
    return new Response(base, { status: 200, headers: HEADERS });
  }
}
