import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { loadGame, loadLevel, type Game, type Level } from "../src/index.ts";

const root = join(import.meta.dirname, "..", "games");
const read = (path: string) => JSON.parse(readFileSync(path, "utf8")) as unknown;

export const gameIds = readdirSync(root).filter((name) => !name.startsWith("."));
export const gameDoc = (id: string) => read(join(root, id, "game.json")) as Record<string, unknown>;
/** A game's level documents as they are on disk, not yet loaded. */
export const levelDocs = (id: string): unknown[] =>
  readdirSync(join(root, id, "levels"))
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => read(join(root, id, "levels", name)));
export const game = (id: string): Game => loadGame(gameDoc(id));
export const levels = (g: Game): Level[] =>
  readdirSync(join(root, g.id, "levels"))
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => loadLevel(g, read(join(root, g.id, "levels", name))));
export const level = (g: Game, map: string[], vars?: Record<string, number>): Level =>
  loadLevel(g, { format: "mulmogamescript-level/0", game: g.id, title: "test", map, ...(vars ? { vars } : {}) });
