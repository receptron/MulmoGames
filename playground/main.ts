// The playground: every game under games/ and its levels, played by the one engine.
import { loadGame, loadLevel, type Game, type Level } from "../src/index.ts";
import { mountGame, type Player } from "../src/player.ts";
import { heldOf } from "./held.ts";
import { boardOf } from "./scores.ts";
import { games } from "virtual:games";

type Entry = { game: Game; doc: unknown; levels: Level[]; assets: Record<string, string> };

// The games this build holds (every one under games/, or the ones the finished site shows), in the order of their ids.
const entries: Entry[] = games.map(({ doc, levels, assets }) => {
  const game = loadGame(doc);
  return { game, doc, levels: levels.map((level) => loadLevel(game, level)), assets };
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
// `random: "fresh"`): a deal to hand to someone, and what a test of such a game starts from. `?level=3` opens its third
// level, and `?daily` its board of the day. These are of the game the page was opened with, not of the next one picked.
const query = new URLSearchParams(location.search);
const whole = (name: string) => (/^-?\d+$/.test(query.get(name) ?? "") ? Number(query.get(name)) : undefined);
const seedAsked = whole("seed");
const levelAsked = whole("level");
const dailyAsked = query.has("daily");
let askedUsed = false;

function open(entry: Entry): void {
  player?.dispose();
  const first = !askedUsed;
  askedUsed = true;
  const startAt = first && levelAsked !== undefined && levelAsked >= 1 && levelAsked <= entry.levels.length ? levelAsked - 1 : 0;
  // Where somebody else finds the same board: today's, or the one dealt from a seed.
  const address = (play: { daily: boolean; level: number; seed?: number }) => {
    const search = play.daily ? "?daily" : play.seed === undefined ? "" : `?seed=${play.seed}${play.level > 0 ? `&level=${play.level + 1}` : ""}`;
    return `${location.origin}${location.pathname}${search}#${entry.game.id}`;
  };
  player = mountGame(stage, entry.game, entry.levels, startAt, (src) => entry.assets[src], {
    onExit: close,
    address,
    // The site's boards of scores, for the games it keeps them of.
    ...(boardOf(entry.game.id) ? { board: boardOf(entry.game.id)! } : {}),
    // The day of a game whose day has a secret is played by the site, where the site holds days.
    ...(entry.game.daily?.secret ? { held: heldOf(entry.game.id) } : {}),
    ...(first && dailyAsked ? { daily: true } : {}),
    ...(first && seedAsked !== undefined ? { seed: seedAsked } : {}),
  });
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

// The shelf: games people made that others liked enough (share/community.ts). Made by users, not by us — every
// word is set as text, and each is played on its own page. A site without the service has none.
type Shelved = { title: string; author?: string; path: string; likeCount: number };
void (async () => {
  const response = await fetch("/api/community/games").catch(() => null);
  if (!response?.ok || !(response.headers.get("content-type") ?? "").includes("json")) return;
  const shelved = ((await response.json().catch(() => null)) as { games?: Shelved[] } | null)?.games ?? [];
  if (shelved.length === 0) return;
  const shelf = document.getElementById("community")!;
  const list = shelf.querySelector("ul")!;
  for (const one of shelved) {
    const link = document.createElement("a");
    link.href = one.path;
    const name = document.createElement("strong");
    name.textContent = one.title;
    const about = document.createElement("span");
    about.textContent = `${one.author ? `by ${one.author} · ` : ""}♥ ${one.likeCount}`;
    link.append(name, about);
    const item = document.createElement("li");
    item.append(link);
    list.append(item);
  }
  shelf.hidden = false;
})();
