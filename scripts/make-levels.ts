// Makes levels for the two puzzles whose boards are of fewest moves, many at a time, and keeps the few worth playing:
// each map is drawn by chance from a seed, solved by the engine itself (scripts/rate-levels.ts), and kept only if its
// shortest solution is long and there are few of it. What comes out is candidates: a level is added to a game only
// after somebody has played it.
//
//   node scripts/make-levels.ts lantern-keeper --tries 3000 --seed 1 --keep 12 --out <dir>
//   node scripts/make-levels.ts mosaic-drop --tries 3000 --seed 1 --keep 12 --out <dir>
//
// The same seed makes the same levels. How a map of each game is drawn is below; how it plays is the game's alone.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadGame, loadLevel, startLevel, type Game } from "../src/index.ts";
import { rate, type Rating } from "./rate-levels.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Chance from a seed (mulberry32): the same seed, the same levels. */
function chance(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const whole = (from: number, to: number) => from + Math.floor(next() * (to - from + 1));
  const one = <T>(list: T[]): T => list[Math.floor(next() * list.length)]!;
  return { next, whole, one };
}
type Chance = ReturnType<typeof chance>;
type Grid = string[][];
const walled = (width: number, height: number): Grid =>
  Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => (x === 0 || y === 0 || x === width - 1 || y === height - 1 ? "#" : ".")));
const free = (grid: Grid) => grid.flatMap((row, y) => row.flatMap((cell, x) => (cell === "." ? [{ x, y }] : [])));

/** What a game's maps are drawn like, and which of the solved ones are worth keeping. */
type Recipe = { draw: (by: Chance) => Grid | null; worth: (rated: Rating) => boolean; value: (rated: Rating) => number };

const RECIPES: Record<string, Recipe> = {
  // A hall of pillars, two or three lanterns and their pedestals, and the keeper. A lantern in a corner cannot move.
  "lantern-keeper": {
    draw(by) {
      const grid = walled(by.whole(7, 9), by.whole(6, 8));
      const pillars = by.whole(2, 7);
      for (let n = 0; n < pillars; n++) {
        const at = by.one(free(grid));
        grid[at.y]![at.x] = "#";
      }
      const put = (mark: string, fits: (x: number, y: number) => boolean = () => true): boolean => {
        const where = free(grid).filter(({ x, y }) => fits(x, y));
        if (where.length === 0) return false;
        const at = by.one(where);
        grid[at.y]![at.x] = mark;
        return true;
      };
      const wall = (x: number, y: number) => grid[y]![x] === "#";
      const cornered = (x: number, y: number) => (wall(x - 1, y) || wall(x + 1, y)) && (wall(x, y - 1) || wall(x, y + 1));
      const lanterns = by.whole(2, 3);
      for (let n = 0; n < lanterns; n++) if (!put("_")) return null;
      for (let n = 0; n < lanterns; n++) if (!put("o", (x, y) => !cornered(x, y))) return null;
      return put("k") ? grid : null;
    },
    worth: (rated) => rated.moves >= 24 && rated.ways <= 3,
    value: (rated) => rated.moves - 4 * (rated.ways - 1) + Math.log10(rated.looked),
  },
  // Ledges and steps, and tiles of two to four glazes laid where they rest, no two of a glaze touching. A glaze of
  // three is the one to think about: two of them must not meet before the third is beside them.
  "mosaic-drop": {
    draw(by) {
      const grid = walled(by.whole(8, 10), by.whole(6, 8));
      const height = grid.length;
      const width = grid[0]!.length;
      const ledges = by.whole(2, 5);
      for (let n = 0; n < ledges; n++) {
        const y = by.whole(2, height - 2);
        const from = by.whole(1, width - 3);
        const long = by.whole(1, 4);
        for (let x = from; x < Math.min(width - 1, from + long); x++) grid[y]![x] = "#";
      }
      const glazes = ["a", "b", "c", "d"].slice(0, by.whole(2, 4));
      for (const glaze of glazes) {
        const count = by.next() < 0.45 ? 3 : 2;
        for (let n = 0; n < count; n++) {
          const where = free(grid).filter(
            ({ x, y }) => grid[y + 1]![x] !== "." && [grid[y]![x - 1], grid[y]![x + 1], grid[y - 1]![x], grid[y + 1]![x]].every((beside) => beside !== glaze),
          );
          if (where.length === 0) return null;
          const at = by.one(where);
          grid[at.y]![at.x] = glaze;
        }
      }
      return grid;
    },
    worth: (rated) => rated.moves >= 12 && rated.firsts * 2 <= rated.opens,
    value: (rated) => rated.moves + Math.log10(rated.looked) - (4 * rated.firsts) / rated.opens,
  },
};

const [id, ...rest] = process.argv.slice(2);
const recipe = id ? RECIPES[id] : undefined;
if (!id || !recipe) throw new Error(`which game? one of: ${Object.keys(RECIPES).join(", ")}`);
const flag = (name: string, otherwise: string) => (rest.includes(name) ? rest[rest.indexOf(name) + 1]! : otherwise);
const tries = Number(flag("--tries", "1000"));
const keep = Number(flag("--keep", "12"));
const most = Number(flag("--max", "60000"));
const out = flag("--out", join(ROOT, "candidates", id));
const by = chance(Number(flag("--seed", "1")));

const game: Game = loadGame(JSON.parse(readFileSync(join(ROOT, "games", id, "game.json"), "utf8")));
const kept: { map: string[]; rated: Rating }[] = [];
const seen = new Set<string>();
let solved = 0;
for (let n = 0; n < tries; n++) {
  const grid = recipe.draw(by);
  if (!grid) continue;
  const map = grid.map((row) => row.join(""));
  if (seen.has(map.join("\n"))) continue;
  seen.add(map.join("\n"));
  let rated: Rating;
  try {
    const start = startLevel(game, loadLevel(game, { format: "mulmogamescript-level/0", game: id, title: "candidate", map }));
    // A map is kept as it is drawn: one whose opening already clears something is another map.
    if (start.outcome || start.entities.length !== map.join("").replace(/\./g, "").length) continue;
    rated = rate(game, start, most);
  } catch {
    // Refused by the game's own checks of a level.
    continue;
  }
  if (!rated.solved) continue;
  solved++;
  if (recipe.worth(rated)) kept.push({ map, rated });
}
kept.sort((one, other) => recipe.value(other.rated) - recipe.value(one.rated));
mkdirSync(out, { recursive: true });
console.log(`${tries} drawn, ${solved} can be solved, ${kept.length} worth a look; the best ${Math.min(keep, kept.length)} written to ${out}`);
for (const [at, { map, rated }] of kept.slice(0, keep).entries()) {
  const name = `${String(at + 1).padStart(2, "0")}.json`;
  const title = `Candidate ${at + 1}`;
  writeFileSync(join(out, name), `${JSON.stringify({ format: "mulmogamescript-level/0", game: id, title, author: "MulmoGameScript", map }, null, 2)}\n`);
  console.log(`\n${name}  ${rated.moves} moves, ${rated.ways} ways, ${rated.firsts}/${rated.opens} first moves, ${rated.looked} positions`);
  console.log(map.join("\n"));
}
