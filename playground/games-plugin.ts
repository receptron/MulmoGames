// The games a build of the playground holds, as one module (`virtual:games`): each game's document, its levels and
// the addresses of its pictures. The whole site holds every folder under games/; the site that shows only what is
// finished (`vite build --mode featured`) holds the ones listed in featured.json — and nothing of the others, not
// their documents and not their pictures, so a game left out cannot be reached by typing its address.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import type { Plugin } from "vite";

const PICTURE = /\.(png|webp|jpe?g)$/;

/** The ids of the games under `folder`, in order; with `only`, those of them it names (each must be there). */
export function gameIds(folder: string, only?: string[]): string[] {
  const all = readdirSync(folder)
    .filter((id) => existsSync(resolve(folder, id, "game.json")))
    .sort((a, b) => a.localeCompare(b));
  if (!only) return all;
  const missing = only.filter((id) => !all.includes(id));
  if (missing.length > 0) throw new Error(`featured.json names games that are not under games/: ${missing.join(", ")}`);
  return all.filter((id) => only.includes(id));
}

/**
 * The module's code: imports of exactly the files of the games named, and the list made of them. With `candidates`
 * (a folder of `<id>/*.json`), a game's levels are followed by the ones there: levels being tried, not yet the game's.
 */
export function gamesModule(folder: string, ids: string[], candidates?: string): string {
  const imports: string[] = [];
  // A path as an import writes one: forward slashes on every system (Windows resolves with backslashes).
  const named = (path: string, query = ""): string => {
    imports.push(`import f${imports.length} from ${JSON.stringify(path.replaceAll("\\", "/") + query)};`);
    return `f${imports.length - 1}`;
  };
  const files = (dir: string, wanted: RegExp) => (existsSync(dir) ? readdirSync(dir).filter((name) => wanted.test(name)) : []).sort();
  const games = ids.map((id) => {
    const at = resolve(folder, id);
    const levels = files(resolve(at, "levels"), /\.json$/).map((name) => named(resolve(at, "levels", name)));
    if (candidates) levels.push(...files(resolve(candidates, id), /\.json$/).map((name) => named(resolve(candidates, id, name))));
    const assets = files(resolve(at, "assets"), PICTURE).map((name) => `${JSON.stringify(`assets/${name}`)}: ${named(resolve(at, "assets", name), "?url")}`);
    return `{ doc: ${named(resolve(at, "game.json"))}, levels: [${levels.join(", ")}], assets: { ${assets.join(", ")} } }`;
  });
  return `${imports.join("\n")}\nexport const games = [\n  ${games.join(",\n  ")},\n];\n`;
}

const NAME = "virtual:games";
const RESOLVED = `\0${NAME}`;

export function games(options: { folder: string; featured?: string; candidates?: string }): Plugin {
  const only = () => (options.featured ? (JSON.parse(readFileSync(options.featured, "utf8")) as { games: string[] }).games : undefined);
  return {
    name: "games",
    resolveId: (id) => (id === NAME ? RESOLVED : undefined),
    load: (id) => (id === RESOLVED ? gamesModule(options.folder, gameIds(options.folder, only()), options.candidates) : undefined),
    // A game, a level or a picture added or taken away while the playground is being worked on: the list is made again.
    configureServer(server) {
      const watched = [options.folder, ...(options.candidates ? [options.candidates] : [])];
      server.watcher.add(watched);
      const again = (path: string) => {
        if (!watched.some((folder) => path.startsWith(folder))) return;
        const module = server.moduleGraph.getModuleById(RESOLVED);
        if (module) server.moduleGraph.invalidateModule(module);
        server.ws.send({ type: "full-reload" });
      };
      server.watcher.on("add", again).on("unlink", again);
    },
  };
}
