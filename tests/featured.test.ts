// The site that shows only what is finished is built from a list (playground/featured.json): its build holds the
// files of the games named there and of no other.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { gameIds, gamesModule } from "../playground/games-plugin.ts";
import { DAILY_PUZZLES } from "../share/daily-puzzles.ts";
import { heldGames } from "../share/held-games.ts";
import { RANKED } from "../share/ranked-ids.ts";

const folder = fileURLToPath(new URL("../games", import.meta.url));
const featured = (JSON.parse(readFileSync(new URL("../playground/featured.json", import.meta.url), "utf8")) as { games: string[] }).games;

describe("the games a build holds", () => {
  test("the whole site holds every game; the finished one, those it names", () => {
    expect(gameIds(folder).length).toBeGreaterThan(30);
    expect(gameIds(folder, featured)).toEqual([...featured].sort());
    expect(() => gameIds(folder, ["pebble-pop", "no-such-game"])).toThrow(/no-such-game/);
  });

  test("the module of the finished site imports nothing of a game left out", () => {
    const code = gamesModule(folder, gameIds(folder, featured));
    const imported = [...code.matchAll(/from "([^"]+)"/g)].map((found) => found[1]!);
    expect(imported.length).toBeGreaterThan(featured.length);
    for (const path of imported)
      expect(
        featured.some((id) => path.includes(`/games/${id}/`)),
        path,
      ).toBe(true);
    // A game's document, each of its levels, and its pictures by the address the build gives them.
    expect(imported.filter((path) => path.includes("/games/pebble-pop/levels/"))).toHaveLength(5);
    expect(code).toContain('"assets/sprites.png": f');
    expect(imported.some((path) => path.endsWith("/games/pebble-pop/assets/sprites.png?url"))).toBe(true);
    expect(gamesModule(folder, gameIds(folder))).toContain("/games/lantern-keeper/game.json");
    // Levels being tried are in a build only when it is given their folder.
    expect(code).not.toContain("/candidates/");
    expect(gamesModule(folder, ["lantern-keeper"])).not.toContain("/candidates/");
    expect(gamesModule(folder, ["lantern-keeper"], fileURLToPath(new URL("../candidates", import.meta.url)))).toContain("/candidates/lantern-keeper/01.json");
  });

  test("every game shown there is one the service keeps a board of, verifies as a daily puzzle, or whose day it holds", () => {
    // What competes there is what is finished: the lists are kept together.
    expect([...featured].sort()).toEqual([...RANKED, ...DAILY_PUZZLES, ...Object.keys(heldGames)].sort());
  });
});

describe("levels being tried (candidates/)", () => {
  test("each is a level its game takes", async () => {
    const { readdirSync } = await import("node:fs");
    const { loadLevel, startLevel } = await import("../src/index.ts");
    const { game } = await import("./helpers.ts");
    const root = fileURLToPath(new URL("../candidates", import.meta.url));
    for (const id of readdirSync(root).filter((name) => !name.startsWith("."))) {
      const of = game(id);
      for (const name of readdirSync(`${root}/${id}`)) {
        const level = loadLevel(of, JSON.parse(readFileSync(`${root}/${id}/${name}`, "utf8")));
        expect(startLevel(of, level).outcome, `${id}/${name}`).toBeNull();
      }
    }
  });
});

// What people make is shared on the site that shows only what is finished too: it serves the same service and the
// same pages for a shared game as the whole site, from the same store.
describe("sharing on the finished site", () => {
  const text = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  test("a shared game's addresses lead to the page that plays it, as on the whole site", () => {
    expect(text("../playground/public-featured/_redirects")).toBe(text("../playground/public/_redirects"));
    expect(text("../featured/functions/p/[id].ts")).toContain("functions/p/[id].ts");
    expect(text("../featured/functions/games/[user]/[id].ts")).toContain("functions/games/[user]/[id].ts");
  });
  test("the view an assistant's conversation shows loads its scripts from the site, which lets it: on both sites", () => {
    // The view stands at another origin (the assistant's), so what it loads from /assets/ must say it may be loaded
    // from anywhere; without these lines the view the MCP server hands out shows nothing. (A checkout on Windows ends
    // its lines its own way.)
    for (const path of ["../playground/public/_headers", "../playground/public-featured/_headers"]) {
      const headers = readFileSync(new URL(path, import.meta.url), "utf8");
      expect(headers, path).toMatch(/^\/assets\/\*\r?\n {2}Access-Control-Allow-Origin: \*\r?\n {2}Cross-Origin-Resource-Policy: cross-origin\r?$/m);
    }
  });

  test("shared games are kept in the one namespace both sites are bound to", () => {
    const bound = (toml: string) => /\[\[kv_namespaces\]\]\s*binding = "GAMES"\s*id = "([0-9a-f]{32})"/.exec(toml)?.[1];
    expect(bound(text("../featured/wrangler.toml"))).toBeDefined();
    expect(bound(text("../featured/wrangler.toml"))).toBe(bound(text("../wrangler.toml")));
  });

  test("staging mirrors every featured function route and never reuses production storage bindings", () => {
    const walk = (root: string, prefix = ""): string[] =>
      readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        return entry.isDirectory() ? walk(`${root}/${entry.name}`, rel) : [rel];
      });
    const featuredRoutes = walk(fileURLToPath(new URL("../featured/functions", import.meta.url))).sort();
    const stagingRoutes = walk(fileURLToPath(new URL("../staging/functions", import.meta.url)))
      .filter((path) => path !== "_middleware.ts")
      .sort();
    expect(stagingRoutes).toEqual(featuredRoutes);

    const prod = text("../featured/wrangler.toml");
    const staging = text("../staging/wrangler.toml");
    const valueOf = (toml: string, key: string) => new RegExp(`${key}\\s*=\\s*"([^"]+)"`).exec(toml)?.[1];
    expect(valueOf(staging, "database_id")).not.toBe(valueOf(prod, "database_id"));
    expect(valueOf(staging, "database_name")).not.toBe(valueOf(prod, "database_name"));
    expect(valueOf(staging, "id")).not.toBe(valueOf(prod, "id"));
    expect(valueOf(staging, "bucket_name")).not.toBe(valueOf(prod, "bucket_name"));
  });
});
