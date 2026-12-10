// Dynamic OGP injection for standalone shared-game pages (/p/<id>): title, creator, summary, escaping and headers.
import { describe, expect, test } from "vitest";
import type { Shared, Store } from "../share/api.ts";
import { injectOgp, renderPlayPage, type OgpEnv } from "../share/ogp.ts";

const BASE = '<!doctype html><html lang="en"><head><meta charset="utf-8" /><title>A game — MulmoGames</title></head><body></body></html>';

function memory(entries: Record<string, string> = {}): Store {
  const kept = new Map<string, string>(Object.entries(entries));
  return {
    get: async (key) => kept.get(key) ?? null,
    put: async (key, value) => void kept.set(key, value),
    delete: async (key) => void kept.delete(key),
    list: async ({ prefix }) => ({ keys: [...kept.keys()].filter((name) => name.startsWith(prefix)).map((name) => ({ name })) }),
  };
}

const sample = (overrides: Partial<Shared> = {}): Shared => ({
  id: "AbCdEf123456",
  game: { title: "Midnight Harbor", description: "A voiced harbor mystery." },
  levels: [{}],
  title: "Midnight Harbor",
  author: "Satoshi",
  created: "2026-12-06T00:00:00Z",
  owner: "hash",
  ...overrides,
});

describe("standalone /p/<id> OGP", () => {
  test("injects escaped title, author, description and canonical URL into play.html", async () => {
    const shared = sample();
    const env: OgpEnv = { GAMES: memory({ [`g:${shared.id}`]: JSON.stringify(shared) }), page: async () => BASE };
    const response = await renderPlayPage(new Request(`https://games.example/p/${shared.id}`), env, shared.id);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(response.headers.get("x-robots-tag")).toBe("noindex");
    expect(response.headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(response.headers.get("cross-origin-embedder-policy")).toBe("require-corp");

    const html = await response.text();
    expect(html).toContain("<title>Midnight Harbor — MulmoGames</title>");
    expect(html).toContain('<meta property="og:title" content="Midnight Harbor — by Satoshi" />');
    expect(html).toContain('<meta property="og:description" content="A voiced harbor mystery. — by Satoshi" />');
    expect(html).toContain('<meta property="og:url" content="https://games.example/p/AbCdEf123456" />');
    expect(html).toContain('<meta name="twitter:card" content="summary" />');
  });

  test("a work with a cover is a card with its picture, at the cover's own address", () => {
    const html = injectOgp(BASE, sample({ cover: "CoVeR1234567" }), "https://games.example/games/satoshi/AbCdEf123456");
    expect(html).toContain('<meta property="og:image" content="https://games.example/api/games/AbCdEf123456/cover" />');
    expect(html).toContain('<meta name="twitter:image" content="https://games.example/api/games/AbCdEf123456/cover" />');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />');
    expect(injectOgp(BASE, sample(), "https://games.example/p/AbCdEf123456")).not.toContain("og:image");
  });

  test("escapes HTML special characters in user-chosen title, author and description", () => {
    const hostile = sample({
      title: '"><script>alert(1)</script>',
      author: "A&B <C>",
      game: { description: 'Line "one" & <img src=x>' },
    });
    const html = injectOgp(BASE, hostile, "https://games.example/p/AbCdEf123456");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).toContain("&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("A&amp;B &lt;C&gt;");
  });

  test("preserves dollar-sign replacement sequences literally in title and description", () => {
    const tricky = sample({
      title: "Win $& or $100",
      author: "A$'B",
      game: { description: "Cost: $`50 and $$" },
    });
    const html = injectOgp(BASE, tricky, "https://games.example/p/AbCdEf123456");
    expect(html).toContain("<title>Win $&amp; or $100 — MulmoGames</title>");
    expect(html).toContain('<meta property="og:title" content="Win $&amp; or $100 — by A$&#39;B" />');
    expect(html).toContain('<meta property="og:description" content="Cost: $`50 and $$ — by A$&#39;B" />');
  });

  test("falls back cleanly to base play.html when the game is missing or unconfigured", async () => {
    const env: OgpEnv = { GAMES: memory(), page: async () => BASE };
    const missing = await renderPlayPage(new Request("https://games.example/p/Nope12345678"), env, "Nope12345678");
    expect(missing.status).toBe(200);
    expect(await missing.text()).toBe(BASE);
    expect(missing.headers.get("x-robots-tag")).toBe("noindex");
  });
});
