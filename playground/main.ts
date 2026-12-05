// The playground: every game under games/ and its levels, played by the one engine.
import { loadGame, loadLevel, type Game, type Level } from "../src/index.ts";
import { mountGame, type Player } from "../src/player.ts";

const gameDocs = import.meta.glob("../games/*/game.json", { eager: true, import: "default" });
const levelDocs = import.meta.glob("../games/*/levels/*.json", { eager: true, import: "default" });

/** Every picture beside a game document, by its path, as the URL the build gave it. */
const assetUrls = import.meta.glob("../games/*/assets/*.{png,webp,jpg,jpeg}", { eager: true, query: "?url", import: "default" }) as Record<string, string>;

type Entry = { game: Game; doc: unknown; levels: Level[]; folder: string };

const entries: Entry[] = Object.entries(gameDocs)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([path, doc]) => {
    const game = loadGame(doc);
    const folder = path.replace(/game\.json$/, "levels/");
    const levels = Object.keys(levelDocs)
      .filter((p) => p.startsWith(folder))
      .sort()
      .map((p) => loadLevel(game, levelDocs[p]));
    return { game, doc, levels, folder: path.replace(/game\.json$/, "") };
  });

const nav = document.getElementById("games")!;
const stage = document.getElementById("stage")!;
const script = document.getElementById("script")!;
let player: Player | undefined;

// On a phone the page is one thing at a time: the list of games, or a game filling the screen.
const phone = window.matchMedia("(max-width: 760px)");

function close(): void {
  player?.dispose();
  player = undefined;
  document.body.classList.remove("playing");
  [...nav.children].forEach((button) => button.classList.remove("active"));
  history.replaceState(null, "", location.pathname);
}

// `?seed=…` in the address deals the first play of the game opened with the page from that seed (a game with
// `random: "fresh"`): a deal to hand to someone, and what a test of such a game starts from.
const seedAsked = /^-?\d+$/.test(new URLSearchParams(location.search).get("seed") ?? "") ? Number(new URLSearchParams(location.search).get("seed")) : undefined;
let seedUsed = false;

function open(entry: Entry): void {
  player?.dispose();
  const seed = seedUsed ? undefined : seedAsked;
  seedUsed = true;
  player = mountGame(stage, entry.game, entry.levels, 0, (src) => assetUrls[entry.folder + src], { onExit: close, ...(seed === undefined ? {} : { seed }) });
  document.body.classList.add("playing");
  script.textContent = JSON.stringify(entry.doc, null, 2);
  [...nav.children].forEach((button, i) => button.classList.toggle("active", entries[i] === entry));
  history.replaceState(null, "", `#${entry.game.id}`);
}

for (const entry of entries) {
  const button = document.createElement("button");
  const name = document.createElement("strong");
  name.textContent = entry.game.title;
  const about = document.createElement("span");
  about.textContent = `${entry.game.description ?? ""}${entry.levels.length > 1 ? ` · ${entry.levels.length} levels` : ""}`;
  button.append(name, about);
  button.onclick = () => open(entry);
  nav.append(button);
}

const asked = entries.find((e) => e.game.id === location.hash.slice(1));
// A phone with no game asked for starts at the list; a wide page shows the first game beside it.
if (asked || !phone.matches) open(asked ?? entries[0]!);
