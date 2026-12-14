// The browser shell around a game: turns keys, clicks and swipes into inputs, shows the HUD and
// the result, plays sounds. Which inputs exist comes from the game's `controls`.
import { dailyLevel, dailySeed, dayNumber, dayOf } from "./daily.ts";
import {
  bestOf,
  betters,
  buttonsOf,
  cameraOf,
  carriedOf,
  hudValues,
  lookingOf,
  musicOf,
  padsOf,
  panelsOf,
  sceneOf,
  shareOf,
  type HudItem,
  type Place,
} from "./engine.ts";
import { madeOf, play, prepare, quiet, setQuiet, watchers, type Playing } from "./audio.ts";
import { drop, hush, setVoiceOff, speak, voiceFell, voiceOff, voiceOffered, voiceWatchers, voicing, warm, warmAll } from "./speech.ts";
import { linesAhead, speaks, voiceOf } from "./voice.ts";
import type { Frame, Tuned } from "./registry.ts";
import { GridRenderer, STEP_SECONDS, VANISH_SECONDS, type AssetUrl } from "./render/three.ts";
import { cellOf, drawFrame } from "./render/draw.ts";
import { pack, type Packed } from "./replay.ts";
import type { Game, Level } from "./schema.ts";
import { Session } from "./session.ts";
import { FALLBACK_LANGUAGE, type Language } from "./language.ts";
import { SHELL_WORDS, type Where } from "./shell-words.ts";
import { typedKeys } from "./solve.ts";
import { covers, posOf, type Cell, type GameEvent, type GameState } from "./types.ts";
import { contrastOf, lightOf } from "./render/ink.ts";

/** The pace of walking while a direction key is held, in milliseconds a step. */
const WALK_MS = STEP_SECONDS * 1000;

/** How long a step that only moves pieces stays on screen before the next one, in milliseconds. */
const MOVE_MS = 150;

/** How long after a tick was due its sounds are heard: longer than a timer is usually late, shorter than an ear notices. */
const TICK_SOUND_MS = 30;

/** How many ticks a late clock makes up for at once; further behind than this, the time is dropped. */
const MAX_LATE_TICKS = 4;

const KEYS: Record<string, string> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right", w: "up", s: "down", a: "left", d: "right" };

/** The keys of each set a pad may take (`controls.pads.<name>.keys`): up, left, down, right. */
const KEY_SETS = { arrows: ["ArrowUp", "ArrowLeft", "ArrowDown", "ArrowRight"], wasd: ["w", "a", "s", "d"], ijkl: ["i", "j", "k", "l"] };

/** The one pad of `controls.dpad`, among the named ones of `controls.pads`: its direction is `event.dir`. */
const DPAD = "";

/** The ink the shell writes in on a dark ground, and on a light one. */
const INK = { dark: "#e8ebf7", light: "#1f2335" };
/** Words must stand out from their ground at least so much to be read (what is asked of large text). */
const READABLE = 3;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

export type Player = { session: () => Session; dispose: () => void };

/**
 * `onExit`: the host has somewhere to go back to (a list of games); the shell then shows a way back.
 * `seed`: the seed of the first play of a game with `random: 'fresh'`, in place of one picked by chance — a deal
 * handed to someone else, or one a test must know. Plays after the first are dealt by chance as ever.
 * A game with `daily` also has a board of the day, the same for everyone: the shell deals it from the date (UTC), keeps
 * the day's best apart, and offers the result to hand on (`share`). The clock is read here, never in the simulation.
 */
export type PlayerOptions = {
  /** The language of the shell's own words; the page decides it. */
  language?: Language;
  onExit?: () => void;
  /** Optional icon shown beside the game title in the header. */
  icon?: HTMLElement;
  seed?: number;
  /** Begins with the board of the day, where the game has one (`daily`). */
  daily?: boolean;
  /** The address at which somebody else finds the same board — today's, or the one dealt from `seed` — for a result handed on. */
  address?: (play: { daily: boolean; level: number; seed?: number }) => string | undefined;
  /** The boards of scores the page's site keeps of this game, where it keeps any: the shell sends each finished play. */
  board?: Board;
  /** The day's play of a game whose day has a secret (`daily.secret`), where the page's site holds it: without, no day. */
  held?: Held;
  /** Records a replay-verified daily puzzle clear (without a score leaderboard) and returns points earned or a sign-in link. */
  onDailyClear?: (play: { daily: string; log: Packed }) => Promise<{ earned: number; total: number } | { signIn: string } | null>;
  /** Called once when a play is won (or a daily challenge finishes) so the host can update progress & streak. */
  onCleared?: (play: { daily: string | null; level: number; won: boolean; score?: number }) => void;
  /** When in Daily mode, returns the primary next action after finishing (e.g. "Next daily challenge →"). */
  nextDaily?: () => { label: string; go: () => void } | null;
};

/** What the site answered an input of a play it holds: the state as a page may have it, and what the input raised. */
export type HeldAnswer = { state: GameState; changed: boolean; sounds: string[]; toasts: string[]; shake: number; points?: { earned: number; total: number } };
/**
 * A day's play held by the page's site, as the shell asks it. The shell has no play of its own then: every input is
 * sent, and the state shown is the one that comes back — without the secret until the play has ended. `open` gives
 * the asker's play of today as it stands, where to sign in if nobody is signed in, or null where the site holds none.
 * A refusal says why; with `day`, the day asked for is over (the page was left open past midnight).
 */
export type Held = {
  open(): Promise<{ day: string; state: GameState } | { signIn: string } | null>;
  send(day: string, input: GameEvent): Promise<HeldAnswer | { error: string; day?: string; state?: GameState }>;
};

/** Where a player stands on a board, among how many, with their best there; `improved` when this play is that best. */
export type Standing = { rank: number; of: number; best: number; improved: boolean };
/** What the site says of a play sent to it: the score it found by playing it again, and where that stands. */
export type Posted = { score: number; name: string; daily?: Standing; all: Standing; points?: { earned: number; total: number } };
/** A board as it is shown: its first places, and the asker's own name and place when the site knows them. */
/**
 * A name on it may have an address of its own (`link`: who that is, elsewhere), and where the site has signing in
 * and the asker has not, `signIn` is where to go for it.
 */
export type Listed = {
  of: number;
  top: { rank: number; name: string; score: number; link?: string }[];
  name?: string;
  /** The address of the asker's own name, when it has one. */
  link?: string;
  you?: { rank: number; score: number };
  signIn?: string;
  /** A score here needs somebody signed in: `signIn` is the only way to one, and no name is typed. */
  signInNeeded?: boolean;
  /** The score a play on this board must pass today to earn the day's point, where the site gives one. */
  target?: number;
  /** The asker is signed in on the site (their name is theirs by that, not by anything this browser keeps). */
  signedIn?: boolean;
};
/**
 * A site's boards of scores, as the shell asks them. The shell knows no address and holds no key: the page does.
 * `list` gives null where the site keeps no board; `post` sends a whole play — the board it was on and its inputs —
 * and never a score, and gives back words to show when the play or the name was not taken (`askName`: the site
 * knows no name for whoever this is now, and one is to be asked for).
 */
export type Board = {
  list(board: { level: number; daily?: string; limit?: number }): Promise<Listed | null>;
  post(run: { level: number; daily?: string; seed?: number; log: Packed; name?: string }): Promise<Posted | { error: string; askName?: boolean }>;
  /** Ends being signed in, where the site has signing in; fails (rejects) when it could not be done. */
  signOut?(): Promise<void>;
};

/** Mounts a playable game in `container`. Returns a handle to stop it. */
export function mountGame(container: HTMLElement, game: Game, levels: Level[], startAt = 0, assetUrl?: AssetUrl, options: PlayerOptions = {}): Player {
  const shellWords = SHELL_WORDS[options.language ?? FALLBACK_LANGUAGE];
  container.replaceChildren();
  const root = el("div", "gs-player");
  root.style.background = game.theme?.background ?? "#16161e";
  // The look a game gives its interface: its lettering, its colours, the outline of its buttons, how a read-out is set.
  const theme = game.theme ?? {};
  const FONTS: Record<NonNullable<typeof theme.font>, string> = {
    system: 'system-ui, -apple-system, "Segoe UI", sans-serif',
    serif: 'Georgia, "Iowan Old Style", "Palatino Linotype", "Hiragino Mincho ProN", serif',
    mono: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
    rounded: 'ui-rounded, "SF Pro Rounded", "Hiragino Maru Gothic ProN", "Arial Rounded MT Bold", system-ui, sans-serif',
    slab: 'Rockwell, "Roboto Slab", "Courier New", serif',
    condensed: '"Avenir Next Condensed", "Arial Narrow", "Roboto Condensed", Impact, sans-serif',
  };
  if (theme.font) root.style.fontFamily = FONTS[theme.font];
  if (theme.text) root.style.color = theme.text;
  // The shell's own words — the title, what the voice is busy with, how to play — stand on the game's ground, in the
  // game's ink. A game may give a ground that ink cannot be read on (light words for its dark box of talk, and a pale
  // page round it): then the shell's words take an ink that can. What the game draws is as the game said.
  const ground = lightOf(theme.background ?? "#16161e");
  if (ground !== null) {
    const pale = contrastOf(ground, lightOf(INK.light)!) > contrastOf(ground, lightOf(INK.dark)!);
    root.dataset.ground = pale ? "light" : "dark";
    const ink = lightOf(theme.text ?? "#c0caf5");
    if (ink !== null && contrastOf(ground, ink) < READABLE) {
      root.style.setProperty("--gs-ink", pale ? INK.light : INK.dark);
      root.dataset.ink = pale ? "light" : "dark";
    }
  }
  if (theme.accent) root.style.setProperty("--gs-accent", theme.accent);
  if (theme.button) root.style.setProperty("--gs-button", theme.button);
  if (theme.buttonText) root.style.setProperty("--gs-button-text", theme.buttonText);
  root.classList.add(`gs-buttons-${theme.buttonShape ?? "rounded"}`, `gs-readout-${theme.readout ?? "pill"}`);
  if (theme.result === "strip") root.classList.add("gs-result-strip");
  const header = el("div", "gs-header");
  const title = el("div", "gs-title", game.title);
  const picker = el("select", "gs-levels");
  const clearedKey = `mulmogamescript.cleared.${game.id}`;
  const loadCleared = (): Set<number> => {
    try {
      const raw = window.localStorage.getItem(clearedKey);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      return new Set(Array.isArray(parsed) ? parsed.filter((n): n is number => typeof n === "number") : []);
    } catch {
      return new Set();
    }
  };
  const clearedLevels = loadCleared();
  const markLevelCleared = (lvl: number) => {
    if (clearedLevels.has(lvl)) return;
    clearedLevels.add(lvl);
    try {
      window.localStorage.setItem(clearedKey, JSON.stringify([...clearedLevels]));
    } catch {
      // Ignore storage errors.
    }
    const opt = picker.options[lvl];
    if (opt) opt.text = `✓ ${lvl + 1}. ${levels[lvl]!.title}`;
  };
  levels.forEach((level, i) => picker.add(new Option(`${clearedLevels.has(i) ? "✓ " : ""}${i + 1}. ${level.title}`, String(i))));
  // A game of one board has nothing to pick.
  picker.hidden = levels.length < 2;
  const hud = el("div", "gs-hud");
  if (options.onExit) {
    const back = el("button", "gs-back", "‹");
    back.setAttribute("aria-label", shellWords.back);
    back.onclick = options.onExit;
    header.append(back);
  }
  if (options.icon) header.append(options.icon);
  // The shell's own corner of the header: the list of levels, and sound on or off. They stay together on one row.
  const corner = el("div", "gs-corner");
  corner.append(picker);
  header.append(title, corner, hud);
  const stage = el("div", "gs-stage");
  const canvas = el("canvas", "gs-canvas");
  canvas.tabIndex = 0;
  const overlay = el("div", "gs-overlay");
  const dialog = el("div", "gs-dialog");
  const toasts = el("div", "gs-toasts");
  // Read-outs and buttons a game puts over the picture, at an edge or a corner of it.
  const PLACES: Place[] = ["top-left", "top", "top-right", "left", "right", "bottom-left", "bottom", "bottom-right"];
  const placed = new Map<Place, { hud: HTMLElement; panels: HTMLElement; buttons: HTMLElement }>();
  const places = PLACES.map((name) => {
    const box = el("div", `gs-place gs-place-${name}`);
    // A player's pad (`controls.pads`) lies among the buttons of its place.
    const parts = { hud: el("div", "gs-place-hud"), panels: el("div", "gs-place-panels"), buttons: el("div", "gs-place-buttons") };
    box.append(parts.hud, parts.panels, parts.buttons);
    placed.set(name, parts);
    return box;
  });
  // The three along the top share a row, and so do the three along the bottom: on a narrow screen they wrap, never overlap.
  const row = (side: "top" | "bottom") => {
    const box = el("div", `gs-edge gs-edge-${side}`);
    box.append(...places.filter((place) => place.className.includes(`gs-place-${side}`)));
    return box;
  };
  const edges = { top: row("top"), bottom: row("bottom") };
  stage.append(canvas, edges.top, edges.bottom, ...places.filter((place) => !place.parentElement), toasts, dialog, overlay);
  const footer = el("div", "gs-footer");
  // Folded away on a small screen, where the board needs the room; open where there is space.
  const help = el("details", "gs-help");
  help.append(el("summary", "gs-help-title", shellWords.howToPlay), el("div", "gs-help-text", game.howToPlay ?? ""));
  help.open = window.matchMedia("(min-width: 761px)").matches;
  help.hidden = !game.howToPlay;
  const buttons = el("div", "gs-buttons");
  const touch = window.matchMedia("(pointer: coarse)").matches;
  // Direction keys on screen, for a finger: shown by the page's styles where the pointer is coarse.
  const pad = el("div", "gs-pad");
  pad.hidden = !game.controls.dpad;
  const controls = el("div", "gs-controls");
  controls.append(pad, buttons);
  // Lists the game keeps on the screen (an inventory, a choice of stakes): beside the board, not on it.
  const panels = el("div", "gs-panels");
  footer.append(panels, controls, help);
  root.append(header, stage, footer);
  container.append(root);

  const renderer = new GridRenderer(canvas, game, assetUrl);
  // A sheet can arrive in the middle of a move. The renderer redraws what it is showing by itself; drawing the
  // final state here would jump ahead of the frames still to play, which end with a refresh of their own.
  let lostSaid = 0;
  renderer.onSheet = () => {
    // A picture that could not be loaded is said once, and stays said: a board of bare shapes is otherwise a riddle.
    const lost = renderer.lostSheets.length;
    if (lost > lostSaid) {
      lostSaid = lost;
      root.dataset.lost = String(lost);
      root.querySelector(".gs-lost")?.remove();
      root.prepend(el("div", "gs-lost", shellWords.picturesLost(lost)));
    }
    if (pending.length === 0) refresh();
  };
  let index = startAt;
  // The board of the day, where the game has one: the date (UTC) it is being played for, or null in a free play.
  // It is one level dealt anew from the day's seed, or (`levels: "each"`) the levels as they are drawn, each in its turn.
  // Or (`secret`) one level played by the page's site, an input at a time: then there is a day only where a site holds it.
  const dealt = game.random === "fresh";
  const heldDay = game.daily?.secret !== undefined;
  const dayThere = (plan: NonNullable<Game["daily"]>): boolean =>
    heldDay ? options.held !== undefined && plan.level < levels.length : plan.levels === "each" || (dealt && plan.level < levels.length);
  const daily = game.daily !== undefined && levels.length > 0 && dayThere(game.daily) ? game.daily : undefined;
  /** The held play of the day as the site last told it. */
  let heldState: GameState | null = null;
  const today = () => dayOf(Date.now());
  const levelOf = (date: string) => dailyLevel(daily!, levels.length, date);
  // (A held day is begun when the site has said how it stands: below, with its button.)
  let day: string | null = daily && options.daily && !heldDay ? today() : null;
  if (day !== null) index = levelOf(day);
  // A game with `random: 'fresh'` is dealt anew on every play; the seed stays with the session for a replay.
  let given = options.seed;
  const begin = (level: Level) => {
    if (day !== null && heldDay) {
      // Nothing is played here: the session only carries the state the site told.
      const carried = new Session(game, level);
      carried.state = heldState!;
      return carried;
    }
    if (day !== null && dealt) return new Session(game, level, dailySeed(game.id, day));
    if (game.random !== "fresh" || level.seed !== undefined) return new Session(game, level);
    const seed = given ?? Math.floor(Math.random() * 0x100000000);
    return new Session(game, level, seed | 0);
  };
  let session = begin(levels[index]!);

  // Entities that jumped during the input being shown; told to the renderer once.
  let warped: number[] = [];
  const show = (state: GameState, instant = false) => {
    renderer.setState(state, instant, warped);
    warped = [];
    const chipOf = (item: HudItem) => {
      const chip = el("span", `gs-chip gs-size-${item.size ?? "medium"}${item.turned ? " gs-turned" : ""}`);
      chip.append(el("span", "gs-chip-label", item.label));
      if (item.bar) {
        // A gauge: the number is still there for a reader that cannot see the bar.
        const bar = el("span", "gs-bar");
        const fill = el("span", "gs-bar-fill");
        fill.style.width = `${Math.round(item.bar.fraction * 100)}%`;
        fill.style.background = item.bar.color;
        bar.append(fill);
        bar.setAttribute("role", "meter");
        bar.setAttribute("aria-valuenow", item.value);
        chip.append(bar);
      } else {
        const value = el("span", "gs-chip-value", item.value);
        if (item.color) value.style.color = item.color;
        chip.append(value);
      }
      return chip;
    };
    const items = hudValues(game, state);
    // The best a player ended with on this level, beside what the game shows of itself.
    const kept = best();
    hud.replaceChildren(
      ...items.filter((item) => !item.place).map(chipOf),
      ...(kept === null ? [] : [chipOf({ label: shellWords.best, value: String(kept) })]),
    );
    for (const [name, parts] of placed) parts.hud.replaceChildren(...items.filter((item) => item.place === name).map(chipOf));
    // Buttons that are there only at times, and their labels as the state has them.
    const there = new Map(buttonsOf(game, state).map((button) => [button.name, button]));
    for (const [name, node] of buttonNodes) {
      const button = there.get(name);
      node.hidden = !button;
      node.disabled = button?.disabled === true;
      if (button) node.textContent = touch || !button.keys?.[0] ? button.label : `${button.label} (${keyName(button.keys[0])})`;
    }
    // A player's pad is there while its `when` holds.
    const padsThere = game.controls.pads ? padsOf(game, state) : [];
    for (const [name, node] of stickNodes) node.hidden = !padsThere.includes(name);
    const shownPanels = panelsOf(game, state);
    const panelBox = (panel: (typeof shownPanels)[number]) => {
      const box = el("div", panel.layout === "list" ? "gs-panel gs-panel-list" : "gs-panel");
      box.dataset.panel = panel.name;
      if (panel.title) box.append(el("span", "gs-panel-title", panel.title));
      panel.items.forEach((item, index) => {
        const node = el("button", "gs-button gs-panel-item", item.label);
        node.disabled = item.disabled === true;
        node.onclick = () => {
          startClock();
          send({ type: "input.pick", panel: panel.name, index });
        };
        box.append(node);
      });
      return box;
    };
    panels.replaceChildren(...shownPanels.filter((panel) => !panel.place).map(panelBox));
    for (const [name, parts] of placed) {
      const here = shownPanels.filter((panel) => panel.place === name);
      parts.panels.replaceChildren(...here.map(panelBox));
      // A list wants the width of the screen: its place then takes a row of its own.
      parts.panels.parentElement!.classList.toggle(
        "gs-place-wide",
        here.some((panel) => panel.layout === "list"),
      );
    }
    layout();
  };
  /**
   * Makes room for what lies over the picture: the board is drawn in what is left of the stage. A camera that
   * chases shows a world, not a board, and is drawn under the read-outs instead.
   */
  let room = "";
  const layout = () => {
    // A camera that chases or scrolls shows a world, not a board: that is drawn under the read-outs instead.
    if (game.camera?.chase || game.camera?.view) return;
    const filled = (name: Place) => {
      const parts = placed.get(name)!;
      return [parts.hud, parts.panels, parts.buttons].some((part) => [...part.children].some((child) => !(child as HTMLElement).hidden));
    };
    const taken = (name: Place, side: "width" | "height") => (filled(name) ? Math.ceil(placed.get(name)!.hud.parentElement!.getBoundingClientRect()[side]) : 0);
    const edge = (side: "top" | "bottom") =>
      PLACES.some((name) => name.startsWith(side) && filled(name)) ? Math.ceil(edges[side].getBoundingClientRect().height) : 0;
    // The end of a play told in a strip (theme.result) is not laid over the picture: the board is drawn above it.
    const strip = theme.result === "strip" && overlay.classList.contains("gs-show") ? Math.ceil(overlay.getBoundingClientRect().height) : 0;
    const [top, bottom] = [edge("top"), Math.max(edge("bottom"), strip)];
    const [left, right] = [taken("left", "width"), taken("right", "width")];
    const inset = `${top} ${right} ${bottom} ${left}`;
    if (inset === room) return;
    room = inset;
    // A canvas does not stretch between its edges as a box does: it is given its place and its size.
    canvas.style.inset = `${top}px auto auto ${left}px`;
    canvas.style.width = `calc(100% - ${left + right}px)`;
    canvas.style.height = `calc(100% - ${top + bottom}px)`;
  };
  // The rows wrap when the screen narrows or a phone is turned, and are then a different height: the board's room is
  // measured again whenever they or the stage change size, not only when the state does.
  const measured = new ResizeObserver(() => layout());
  for (const box of [stage, edges.top, edges.bottom, overlay, ...places]) measured.observe(box);
  const buttonNodes = new Map<string, HTMLButtonElement>();
  /** The box of each named pad: its cross, and the one button that may sit in the middle of it. */
  const stickNodes = new Map<string, HTMLElement>();
  // What a player ended with at best, kept by the browser for each level: never part of the state.
  // The best of a day's board is that day's alone.
  const bestKey = () => (day !== null ? `mulmogamescript.daily.${game.id}.${day}` : `mulmogamescript.best.${game.id}.${levels[index]!.title}`);
  const best = (): number | null => {
    if (game.best === undefined) return null;
    try {
      const kept = window.localStorage.getItem(bestKey());
      return kept === null || !Number.isFinite(Number(kept)) ? null : Number(kept);
    } catch {
      return null;
    }
  };
  /** The state whose end was last looked at, and whether it beat what was kept. */
  let ended: { state: GameState; beaten: boolean } | null = null;
  const record = (state: GameState): boolean => {
    if (ended?.state === state) return ended.beaten;
    const reached = bestOf(game, state);
    const before = best();
    const beaten = reached !== null && (before === null || betters(game, reached, before));
    if (beaten) {
      try {
        window.localStorage.setItem(bestKey(), String(reached));
      } catch {
        // A browser that keeps nothing: the play still ends as it should.
      }
    }
    ended = { state, beaten };
    return beaten;
  };
  const keyName = (key: string) => (key === " " ? "Space" : key.toUpperCase());
  /** Shows the notices of an input for a moment each, over the board. */
  const notify = (texts: string[]) => {
    for (const text of texts) {
      const note = el("div", "gs-toast", text);
      toasts.append(note);
      setTimeout(() => note.remove(), 2200);
    }
  };
  // Faces beside messages are cut from a sheet by the page's styles; how many columns a sheet has is known once it has loaded.
  const face = (portrait: { sheet: string; frame: number }): HTMLElement | null => {
    const sheet = game.assets?.sheets[portrait.sheet];
    if (!sheet) return null;
    const side = 72;
    if ("draw" in sheet) {
      const [cw, ch] = cellOf(sheet);
      // A face the script draws: drawn here again at the size it is shown, sharp on any screen.
      const shapes = sheet.draw[portrait.frame];
      if (!shapes) return null;
      const drawn = el("canvas", "gs-face");
      const dense = Math.min(window.devicePixelRatio || 1, 3);
      drawn.width = Math.round(side * dense);
      drawn.height = Math.round(((side * ch) / cw) * dense);
      drawn.style.width = `${side}px`;
      drawn.style.height = `${(side * ch) / cw}px`;
      drawFrame(drawn.getContext("2d")!, shapes, drawn.width, drawn.height);
      return drawn;
    }
    const url = assetUrl?.(sheet.src);
    if (!url) return null;
    // Its cell of the sheet, drawn on a canvas — from the picture the renderer has loaded already, where it has: the
    // board's pictures are then the face's too, with nothing asked for again and nothing left to a style to fetch.
    const node = el("canvas", "gs-face");
    node.style.width = `${side}px`;
    const given = sheet.grid ? null : cellOf({ cell: sheet.cell! });
    node.style.height = `${given ? (side * given[1]) / given[0] : side}px`;
    const paint = (image: CanvasImageSource, width: number, height: number) => {
      // A sheet cut into a grid has cells of whatever the picture gives.
      const [cw, ch] = given ?? [width / sheet.grid![0], height / sheet.grid![1]];
      const columns = sheet.grid ? sheet.grid[0] : Math.max(1, Math.round(width / cw));
      const dense = Math.min(window.devicePixelRatio || 1, 3);
      node.width = Math.round(side * dense);
      node.height = Math.round(((side * ch) / cw) * dense);
      node.style.height = `${(side * ch) / cw}px`;
      const pen = node.getContext("2d")!;
      pen.imageSmoothingEnabled = !sheet.pixelated;
      pen.drawImage(image, (portrait.frame % columns) * cw, Math.floor(portrait.frame / columns) * ch, cw, ch, 0, 0, node.width, node.height);
    };
    const loaded = renderer.pictureOf(portrait.sheet);
    if (loaded) paint(loaded.image, loaded.width, loaded.height);
    else {
      // Not on the board (yet): asked for as the renderer asks, so that the two are one request to the browser.
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.onload = () => paint(image, image.naturalWidth, image.naturalHeight);
      image.src = url;
    }
    return node;
  };

  // The sounds JingleScript makes are begun at once: by the first move most are ready.
  prepare(game.sounds);
  // How far that is — how many there are, how many are ready — is written on the element as each is made, for a check to read.
  const made = () => {
    if (madeOf(game.sounds).sounds > 0) root.dataset.audio = JSON.stringify(madeOf(game.sounds));
  };
  watchers.add(made);
  made();
  /**
   * Plays the sounds of an input one after another, the first `delay` seconds from now. `tuned` says which of the
   * input's sounds are played higher or louder than written, by their place among all of them; `from` is the place
   * of the first of `names` there (a step of several shown one by one).
   */
  const sound = (names: string[], delay = 0, tuned: Tuned[] = [], from = 0) =>
    names.forEach((name, i) => {
      const found = game.sounds?.[name];
      const how = tuned.find((one) => one.at === from + i);
      if (found) play(found, delay + i * 0.06, how ? { pitch: how.pitch, gain: how.gain } : {});
    });

  // Music is the sound the state names, played again as it ends. It starts with the player's
  // first input (a browser allows no sound before one) and changes when the state names another.
  const disposals: (() => void)[] = [];
  let playing: string | null = null;
  let voice: Playing | null = null;
  let again: ReturnType<typeof setTimeout> | undefined;
  let touched = false;
  const stopMusic = () => {
    clearTimeout(again);
    voice?.stop();
    voice = null;
    playing = null;
  };
  const music = () => {
    const name = touched ? musicOf(game, session.state) : null;
    if (name === playing) return;
    stopMusic();
    if (!name) return;
    playing = name;
    const loop = () => {
      // A tune of notes is played again as it ends; a sound of JingleScript goes round by itself, without a seam.
      voice = play(game.sounds![name]!, 0, { loop: true });
      if (Number.isFinite(voice.seconds)) again = setTimeout(loop, Math.max(50, voice.seconds * 1000));
    };
    loop();
  };

  // One play is heard at a time. An assistant's conversation holds a view for every version of a work it showed, each
  // a page of its own that goes on playing its music when the reader has moved to the next: a play that is touched says
  // so to the others of its origin, and one that hears it, or has gone out of sight, falls silent until it is touched
  // again — its music, its voice and its reading on by itself. (Looks and sounds only: the play itself is where it was.)
  const mine = `${Date.now()}.${Math.random()}`;
  let others: BroadcastChannel | null = null;
  const quieten = () => {
    if (!touched) return;
    touched = false;
    stopMusic();
    window.clearTimeout(autoTimer);
    saying = "";
    hush();
    root.dataset.hushed = "1";
  };
  const touchedNow = () => {
    if (!touched) others?.postMessage(mine);
    touched = true;
    delete root.dataset.hushed;
  };
  try {
    others = new BroadcastChannel("mulmogamescript.heard");
    others.onmessage = (event: MessageEvent<unknown>) => {
      if (event.data !== mine) quieten();
    };
  } catch {
    // (A page that has no such channel: each play sounds for itself.)
  }
  // Out of sight is all of it: a view scrolled away in a conversation, not one a corner of which has left the screen.
  const seen =
    typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver((entries) => entries.some((entry) => !entry.isIntersecting) && quieten());
  seen?.observe(root);
  disposals.push(() => {
    others?.close();
    seen?.disconnect();
  });

  // Steps of the last input still waiting to be shown. The session is already at the final state;
  // only the picture lags behind, so a new input may cut the rest short.
  let pending: Frame[] = [];
  // Where each step's sounds begin among all the sounds of its input, and which of those are tuned.
  const starts = new WeakMap<Frame, number>();
  let tunedNow: Tuned[] = [];
  let timer = 0;
  const flush = () => {
    if (pending.length === 0) return;
    clearTimeout(timer);
    if (pending.length > 0)
      sound(
        pending.flatMap((frame) => frame.sounds),
        0,
        tunedNow,
        starts.get(pending[0]!) ?? 0,
      );
    pending = [];
    refresh();
  };
  const playNext = (shown: GameState) => {
    const frame = pending.shift();
    if (!frame) return refresh();
    sound(frame.sounds, 0, tunedNow, starts.get(frame) ?? 0);
    if (pending.length === 0) return refresh();
    show(frame.state);
    const vanished = frame.state.entities.length < shown.entities.length;
    timer = window.setTimeout(() => playNext(frame.state), vanished ? VANISH_SECONDS * 1000 : MOVE_MS);
  };

  // The message waiting for the player, if any: text to read, or a question with choices.
  let picked = 0;
  let showing: unknown = null;
  // The line now heard, by what it says and how many wait behind it: a line shown again is not said again, the same
  // words met later are. Nothing is said before the player has touched the game — a browser plays no sound till then.
  const voiced = speaks(game) || levels.some((level) => linesAhead(game, [level], undefined).length > 0);
  let saying = "";
  // Every line written out whole — the game's, and this level's people's — is made into speech ahead of time, from the
  // moment the game is opened (the model is on its way before anything is touched; only sounding a line waits for a
  // touch): by the time somebody is spoken to, what they say is ready. Made again when the voice of the
  // lines nobody claims is learnt (a story's narrator), and for another level.
  let ahead = "";
  let unclaimed: string | undefined;
  const AHEAD_ON_A_PHONE = 6;
  const makeAhead = () => {
    if (quiet() || voiceOff()) return;
    const key = `${index}\n${unclaimed ?? ""}`;
    if (key === ahead) return;
    ahead = key;
    // A telephone makes speech slowly and has little memory to do it in: only the lines that come first are made
    // ahead there, and each line then has the two after it made as it is shown.
    const lines = linesAhead(game, [game, levels[index]], unclaimed);
    warmAll(touch ? lines.slice(0, AHEAD_ON_A_PHONE) : lines);
  };
  // Reading on by itself (the Auto button, in a game with spoken lines): a line that is only read — never a question —
  // is answered for the reader a moment after it was heard to its end, or after the time it takes to read where it
  // is not spoken. Whatever the reader does meanwhile counts as ever, and a question waits for them.
  const AUTO_KEY = "mulmogamescript:auto";
  const AFTER_A_LINE = 700;
  const readingTime = (text: string): number => Math.min(9000, 1400 + 70 * Array.from(text).length);
  let auto = false;
  try {
    auto = localStorage.getItem(AUTO_KEY) === "1";
  } catch {
    // (No storage here: it is off until asked for.)
  }
  let autoTimer = 0;
  /** The line the timer is running for. */
  let autoFor = "";
  /** The line whose speech has been heard to its end, or could not be said. */
  let heardLine = "";
  const lineNow = (): string => {
    const message = session.state.messages[0];
    return message && !message.choices && !session.state.outcome ? `${session.state.messages.length}\n${message.who ?? ""}\n${message.text}` : "";
  };
  const onward = (after: number): void => {
    window.clearTimeout(autoTimer);
    const line = lineNow();
    autoFor = line;
    // (Not before the reader has touched anything: a story left on from another visit does not run off unread.)
    if (!auto || !line || !touched) return;
    autoTimer = window.setTimeout(() => {
      if (!auto || lineNow() !== line) return;
      // (Its words are still being written out: a little longer.)
      if (root.dataset.writing) return onward(300);
      send({ type: "input.confirm" });
    }, after);
  };
  const say = () => {
    const [message, ...later] = session.state.messages;
    if (message?.yomi && !message.who && message.voice) unclaimed = message.voice;
    makeAhead();
    const line = message?.yomi && touched && !quiet() && !voiceOff() ? `${session.state.messages.length}\n${message.voice ?? ""}\n${message.yomi}` : "";
    if (line === saying) return;
    saying = line;
    heardLine = "";
    if (!line || !message?.yomi) {
      return hush();
    }
    const { voice, gain } = voiceOf(game, message.voice);
    window.clearTimeout(autoTimer);
    speak(message.yomi, voice, gain, (heard) => {
      if (saying !== line) return;
      heardLine = line;
      onward(heard ? AFTER_A_LINE : readingTime(message.text));
    });
    // What is read next is made meanwhile.
    for (const next of later.slice(0, 2)) if (next.yomi) warm(next.yomi, voiceOf(game, next.voice).voice);
  };
  // Words written out letter by letter (`theme.letters`): which message is being written and how much of it is seen.
  // Only what is seen changes — the whole text is in the page from the start, the rest of it unseen, so nothing moves
  // as it is written. A tap or a key meanwhile shows the rest; the one after reads on.
  const pace = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? undefined : game.theme?.letters;
  let writing: { key: string; letters: string[]; seen: number; timer: number } | null = null;
  let written = "";
  let page: { seen: Text; rest: HTMLElement; more: HTMLElement | null } | null = null;
  const lay = () => {
    if (!page) return;
    const whole = !writing;
    if (writing) {
      page.seen.data = writing.letters.slice(0, writing.seen).join("");
      page.rest.textContent = writing.letters.slice(writing.seen).join("");
    }
    if (page.more) page.more.hidden = !whole;
    if (whole) delete root.dataset.writing;
    else root.dataset.writing = "1";
  };
  /** Ends the writing: with `shown`, the message is remembered as written out and its words are all seen. */
  const wrote = (shown: boolean) => {
    if (writing) {
      window.clearInterval(writing.timer);
      if (shown) written = writing.key;
      if (shown && page) {
        page.seen.data = writing.letters.join("");
        page.rest.textContent = "";
      }
    }
    writing = null;
    lay();
  };
  /** True where a tap or a key was used up showing the rest of the words. */
  const hurried = (): boolean => {
    if (!writing) return false;
    wrote(true);
    // (Hurrying the words is a touch too: a play that had fallen silent is heard again from it.)
    if (!touched) {
      touchedNow();
      music();
      if (voiced) say();
    }
    return true;
  };
  const showMessage = () => {
    const message = session.state.messages[0];
    dialog.classList.toggle("gs-show", message !== undefined);
    if (voiced) say();
    // A line nothing is said of (no voice for it, or the voice off) is read on from by its length, once.
    if (voiced && auto && message && saying === "" && autoFor !== lineNow()) onward(readingTime(message.text));
    if (!message) {
      showing = null;
      page = null;
      wrote(false);
      return;
    }
    if (showing !== message) picked = 0;
    showing = message;
    dialog.replaceChildren();
    const picture = message.portrait ? face(message.portrait) : null;
    const words = el("div", "gs-words");
    if (message.who) words.append(el("div", "gs-who", message.who));
    const text = el("div", "gs-text");
    const seen = document.createTextNode(message.text);
    const rest = el("span", "gs-unwritten");
    text.append(seen, rest);
    words.append(text);
    const said = el("div", "gs-said");
    if (picture) said.append(picture);
    said.append(words);
    dialog.append(said);
    const more = message.choices ? null : el("div", "gs-more", "▼");
    page = { seen, rest, more };
    if (pace) {
      const key = `${session.state.messages.length}\n${message.who ?? ""}\n${message.text}`;
      if (key !== written && writing?.key !== key) {
        wrote(false);
        const begun = { key, letters: Array.from(message.text), seen: 0, timer: 0 };
        begun.timer = window.setInterval(() => {
          begun.seen += 1;
          if (begun.seen >= begun.letters.length) wrote(true);
          else lay();
        }, 1000 / pace);
        writing = begun;
      }
    }
    lay();
    if (!message.choices) {
      dialog.append(more!);
      return;
    }
    const list = el("div", "gs-choices");
    message.choices.forEach((choice, index) => {
      const button = el("button", `gs-choice${index === picked ? " gs-picked" : ""}`, choice.label);
      button.onclick = () => send({ type: "input.choose", index });
      list.append(button);
    });
    dialog.append(list);
  };
  dialog.onclick = (event) => {
    if (event.target instanceof HTMLButtonElement) return;
    if (hurried()) return;
    if (session.state.messages[0] && !session.state.messages[0].choices) send({ type: "input.confirm" });
  };
  /** Keys while a message shows: read on, or move through the choices and pick one. */
  const answer = (key: string): void => {
    const message = session.state.messages[0]!;
    const confirm = key === "Enter" || key === " " || key === "z";
    if (!message.choices) {
      if (confirm && !hurried()) send({ type: "input.confirm" });
      return;
    }
    const step = key === "ArrowDown" || key === "s" ? 1 : key === "ArrowUp" || key === "w" ? -1 : 0;
    const digit = Number(key);
    if (step !== 0) {
      picked = (picked + step + message.choices.length) % message.choices.length;
      showMessage();
    } else if (confirm) send({ type: "input.choose", index: picked });
    else if (digit >= 1 && digit <= message.choices.length) send({ type: "input.choose", index: digit - 1 });
  };

  const refresh = (instant = false) => {
    // What this level, and the map of it now walked, look like where that is not the game's theme.
    renderer.setScene(sceneOf(levels[index]!, session.state));
    show(session.state, instant);
    // The game says nobody looks round now (a map is open): the mouse goes back to the page, to point with.
    if (looks && document.pointerLockElement === canvas && !looking()) document.exitPointerLock();
    // A summary of the state on the element, so an automated check can read it without reaching into the page's scripts.
    const { vars, outcome: result, width, height, entities } = session.state;
    const followed = game.camera ? entities.find((e) => e.type === game.camera!.follow) : undefined;
    root.dataset.state = JSON.stringify({
      level: index,
      map: session.state.map,
      messages: session.state.messages.length,
      vars,
      outcome: result,
      width,
      height,
      entities: entities.length,
      ...(followed ? { follow: posOf(followed) } : {}),
      // The way a chasing camera looks, and whether it has been put aside for the view from above.
      ...(game.camera?.chase ? { camera: cameraOf(game, session.state) } : {}),
      // The seed a play dealt anew began from: with it and the inputs, a check can run the same play without the page.
      ...(session.seed !== undefined ? { seed: session.seed } : {}),
      // The board of the day being played, and which one it is counted from the game's first.
      ...(day !== null ? { daily: day, dailyNumber: dayNumber(daily!.epoch, day) } : {}),
      ...(game.assets ? { sheets: renderer.loadedSheets } : {}),
      // How many entities are drawn as models, and how many pictures are laid on shapes: what a check of the page can count.
      ...(game.assets?.models ? { models: renderer.modelsDrawn, textures: renderer.texturesCut } : {}),
      // Where what can be picked up is on the page, so that a script driving the page can drag it whatever the camera.
      ...(game.controls.drop
        ? {
            drops: entities
              .filter((e) => posOf(e) && (!game.controls.drop!.on || e.type === game.controls.drop!.on))
              .map((e) => ({ type: e.type, ...renderer.clientOf(posOf(e)!) })),
          }
        : {}),
    });
    // How many inputs the play has taken: a page round the shell tells by it that something was played, whatever
    // the summary above happens to show of the game (a piece moved changes nothing there).
    root.dataset.inputs = String(session.log.length);
    showMessage();
    music();
    const outcome = session.state.outcome;
    overlay.replaceChildren();
    delete root.dataset.share;
    if (boardBox?.state !== session.state) delete root.dataset.rank;
    overlay.classList.toggle("gs-show", outcome !== null);
    if (outcome) {
      const beaten = record(session.state);
      if (beaten) show(session.state, instant);
      if (outcome.result === "win" && day === null && levels.length > 1) markLevelCleared(index);
      if (clearedNotified !== session.state) {
        clearedNotified = session.state;
        if (outcome.result === "win" || (day !== null && outcome.result === "end")) {
          const score = bestOf(game, session.state);
          options.onCleared?.({ daily: day, level: index, won: outcome.result === "win", ...(score !== null ? { score } : {}) });
        }
      }
      overlay.append(
        el(
          "div",
          `gs-result gs-${outcome.result}`,
          outcome.result === "win" ? shellWords.levelComplete : outcome.result === "end" ? shellWords.gameOver : shellWords.tryAgain,
        ),
        // Which level it was, where there are several: the name of a puzzle's picture is part of having solved it.
        ...(outcome.result === "win" && levels.length > 1 && day === null ? [el("div", "gs-level-name", levels[index]!.title)] : []),
        ...(day !== null ? [el("div", "gs-level-name", dailyName())] : []),
        el("div", "gs-message", outcome.message),
      );
      const kept = best();
      if (kept !== null) {
        overlay.append(el("div", `gs-best${beaten ? " gs-beaten" : ""}`, `${shellWords.bestNow(day !== null, beaten)}: ${kept}`));
      }
      const dailyClearNote = dailyClearOf(session.state);
      if (dailyClearNote) overlay.append(dailyClearNote);
      const told = handedOn();
      if (told !== null) {
        root.dataset.share = told;
        const share = el("button", "gs-button gs-share", shellWords.shareResult);
        share.onclick = () => void handOn(told, share);
        overlay.append(share);
      }
      askBoard();
      const scores = boardOf(session.state);
      if (scores) overlay.append(scores);
      // The day's board has no next: tomorrow's is tomorrow's.
      const onward = outcome.result === "win" && day === null && index + 1 < levels.length;
      const action = el("button", "gs-button gs-primary", onward ? shellWords.nextLevel : shellWords.playAgain);
      action.onclick = () => (onward ? load(index + 1) : send({ type: "input.restart" }));
      // A day the site holds is played once: there is nothing to press but the way out of it.
      const once = heldDay && day !== null;
      const nextDaily = day !== null ? options.nextDaily?.() : null;
      if (nextDaily) {
        const nextBtn = el("button", "gs-button gs-primary gs-next-daily", nextDaily.label);
        nextBtn.onclick = nextDaily.go;
        overlay.append(nextBtn);
        if (!once) {
          action.className = "gs-button";
          overlay.append(action);
        } else {
          overlay.append(el("div", "gs-once", shellWords.onePlayADay));
        }
      } else {
        overlay.append(once ? el("div", "gs-once", shellWords.onePlayADay) : action);
      }
      // The overlay covers the game's own Undo, wherever the game put it: the last move can be taken back from here,
      // by a finger as well as by a key.
      if (game.controls.undo && !once) {
        const back = el("button", "gs-button gs-takeback", shellWords.undoLastMove);
        back.onclick = () => send({ type: "input.undo" });
        overlay.append(back);
      }
    }
  };

  let clearedNotified: GameState | null = null;
  let dailyClearBox: { state: GameState; node: HTMLElement } | null = null;
  const dailyClearOf = (state: GameState): HTMLElement | null => {
    if (!options.onDailyClear || day === null || heldDay || state.outcome?.result !== "win") return null;
    if (dailyClearBox?.state === state) return dailyClearBox.node;
    const node = el("div", "gs-daily-clear", shellWords.recordingClear);
    const run = { daily: day, log: pack(session.log) };
    dailyClearBox = { state, node };
    void options
      .onDailyClear(run)
      .then((res) => {
        if (!res) return node.remove();
        if ("signIn" in res) {
          node.textContent = "";
          const link = el("a", "gs-signin", shellWords.signInToEarn);
          link.href = res.signIn;
          node.append(link);
          return;
        }
        node.textContent = res.earned > 0 ? shellWords.pointsEarned(res.earned, res.total) : shellWords.clearedToday(res.total);
      })
      .catch(() => node.remove());
    return node;
  };

  // The result of a play that ended, as a few lines to hand on: the game's name (and the day's number), what the game
  // says of the play (`share`), and where the same board is found. Nothing is sent: it is copied, or given to the
  // device's own way of sharing.
  // The site's boards of scores, where the page gave them (`options.board`) and the site has them: a play that ended
  // is sent whole — its inputs, never its score — and the player's place is shown with the board's first few. The
  // first time, a name is asked for; after that every finished play is sent by itself.
  const board = game.best !== undefined ? options.board : undefined;
  /** null until the site has said whether it keeps boards. */
  let boardThere: boolean | null = null;
  let playerName: string | null = null;
  /** Where to go to sign in, when the site has it and the player has not. */
  let signInAt: string | undefined;
  let signedInHere = false;
  let signInFirst = false;
  let boardBox: { state: GameState; node: HTMLElement } | null = null;
  const TOP_SHOWN = 5;
  const boardOf = (state: GameState): HTMLElement | null => {
    if (!board || !boardThere || bestOf(game, state) === null) return null;
    if (boardBox?.state === state) return boardBox.node;
    const node = el("div", "gs-board");
    const on = { level: index, ...(day !== null ? { daily: day } : {}) };
    const run = { ...on, ...(day === null && session.seed !== undefined ? { seed: session.seed } : {}), log: pack(session.log) };
    const note = el("div", "gs-board-note");
    const list = el("ol", "gs-top");
    const form = el("form", "gs-board-name");
    const name = el("input", "gs-name");
    name.placeholder = shellWords.yourName;
    name.maxLength = 24;
    name.setAttribute("autocomplete", "nickname");
    name.setAttribute("aria-label", shellWords.yourNameOnBoard);
    const submit = el("button", "gs-button gs-post", shellWords.postScore);
    form.append(name, submit);
    const again = el("button", "gs-button gs-post gs-again", shellWords.tryAgain);
    const aim = el("div", "gs-board-target");
    const showTop = (listed: Listed | null) => {
      list.replaceChildren();
      if (!listed) return;
      // The day's target, where there is one: said plainly, whoever is asking.
      aim.textContent = listed.target === undefined ? "" : shellWords.target(listed.target);
      if (listed.target !== undefined && !aim.isConnected) list.before(aim);
      const rows = listed.top.slice(0, TOP_SHOWN).map((row) => ({ ...row, you: listed.you?.rank === row.rank && listed.name === row.name }));
      // Their own place under the first few, when it is further down.
      if (listed.you && listed.name && !rows.some((row) => row.you))
        rows.push({ rank: listed.you.rank, name: listed.name, score: listed.you.score, you: true, ...(listed.link ? { link: listed.link } : {}) });
      for (const row of rows) {
        const item = el("li", `gs-top-row${row.you ? " gs-you" : ""}`);
        // A name with an address of its own (who that is, elsewhere) is a link to it: always opened apart, as text.
        const who = el(row.link ? "a" : "span", "gs-top-name", row.name);
        if (who instanceof HTMLAnchorElement && row.link) {
          who.href = row.link;
          who.target = "_blank";
          who.rel = "noopener";
        }
        item.append(el("span", "gs-top-rank", `${row.rank}`), who, el("span", "gs-top-score", `${row.score}`));
        list.append(item);
      }
    };
    const refresh = () => board.list({ ...on, limit: TOP_SHOWN }).then(showTop, () => undefined);
    const offerSignIn = () => {
      if (!signInAt || node.querySelector(".gs-signin")) return;
      const signIn = el("a", "gs-signin", shellWords.orSignIn);
      signIn.href = signInAt;
      // Where a score needs somebody signed in, it is the one way: no name is typed, and the link is the button.
      if (signInFirst) {
        signIn.textContent = shellWords.signIn;
        signIn.classList.add("gs-button", "gs-post");
        note.textContent = shellWords.signInToPost;
        form.replaceWith(signIn);
      } else form.after(signIn);
    };
    const place = (where: Where, stood: Standing) => shellWords.place(where, stood.rank, stood.of);
    const post = async (asName?: string) => {
      note.textContent = shellWords.checkingPlay;
      submit.disabled = true;
      const posted = await board.post({ ...run, ...(asName ? { name: asName } : {}) }).catch(() => ({ error: shellWords.boardUnreachable }));
      submit.disabled = false;
      again.remove();
      if ("error" in posted) {
        // Sent by itself, and the site knows no name for them after all (they were signed in, and are not now): the
        // box for a name, as for anybody new.
        if ("askName" in posted && posted.askName && !form.isConnected) {
          playerName = null;
          signedInHere = false;
          node.querySelector(".gs-signout")?.remove();
          note.textContent = shellWords.putOnBoard;
          node.append(form);
          // The way back in, asked of the site as it is now.
          const now = await board.list({ ...on, limit: TOP_SHOWN }).catch(() => null);
          signInAt = now?.signIn;
          signInFirst = now?.signInNeeded === true;
          offerSignIn();
          return;
        }
        note.textContent = posted.error;
        note.classList.add("gs-refused");
        // Sent by itself (the name is known) and not taken: the same play can be sent again from here.
        if (!form.isConnected) node.append(again);
        return;
      }
      playerName = posted.name;
      form.remove();
      note.classList.remove("gs-refused");
      note.textContent = [
        ...(posted.daily ? [place("today", posted.daily)] : []),
        place("all", posted.all),
        // What the play earned, and what they have in all.
        ...(posted.points?.earned ? [shellWords.pointsEarned(posted.points.earned, posted.points.total)] : []),
      ].join(" · ");
      // What the site made of the play, for a check of the page to read.
      root.dataset.rank = JSON.stringify(posted);
      await refresh();
    };
    again.onclick = () => void post();
    form.onsubmit = (event) => {
      event.preventDefault();
      if (name.value.trim()) void post(name.value.trim());
      else name.focus();
    };
    node.append(el("div", "gs-board-title", shellWords.boardTitle(day !== null)), note, list);
    if (playerName === null) {
      note.textContent = shellWords.putOnBoard;
      node.append(form);
      // Where the site has signing in: the other way to a name, for the plays after this one (the page is left for it).
      offerSignIn();
      void refresh();
    } else void post();
    // Signed in on the site: the way out is here, where being signed in shows. The next play asks who it is again.
    if (signedInHere && board.signOut) {
      const out = el("button", "gs-signout", shellWords.signOut);
      out.onclick = async () => {
        out.disabled = true;
        const done = await board.signOut!().then(
          () => true,
          () => false,
        );
        out.disabled = false;
        // Not signed out (the site could not be reached, or said no): they still are, and the way out is still here.
        if (!done) return void (out.textContent = shellWords.signOutAgain);
        out.remove();
        // Who plays next is asked of the site afresh, and no board is shown until it has answered: the one kept was
        // made for somebody signed in.
        signedInHere = false;
        playerName = null;
        signInAt = undefined;
        boardThere = null;
        boardBox = null;
        boardAsked = false;
      };
      node.append(out);
    }
    boardBox = { state, node };
    return node;
  };
  // The site is asked whether it keeps boards when the first play ends, not before: a game only looked at asks nothing.
  let boardAsked = false;
  const askBoard = () => {
    if (!board || boardAsked) return;
    boardAsked = true;
    board.list({ level: index, ...(day !== null ? { daily: day } : {}), limit: 1 }).then(
      (listed) => {
        boardThere = listed !== null;
        playerName = listed?.name ?? null;
        signInAt = listed?.signIn;
        signedInHere = listed?.signedIn === true;
        signInFirst = listed?.signInNeeded === true;
        if (boardThere && session.state.outcome) refresh(true);
      },
      () => (boardThere = false),
    );
  };

  const dailyName = () => shellWords.dailyName(dayNumber(daily!.epoch, day!) ?? "–");
  const handedOn = (): string | null => {
    const said = shareOf(game, session.state);
    if (said === null) return null;
    const where = options.address?.({ daily: day !== null, level: index, ...(day === null && session.seed !== undefined ? { seed: session.seed } : {}) });
    const name = day !== null ? `${game.title} — ${dailyName()}` : levels.length > 1 ? `${game.title} — ${levels[index]!.title}` : game.title;
    return [name, said, ...(where ? [where] : [])].join("\n");
  };
  const handOn = async (text: string, button: HTMLButtonElement) => {
    const done = (words: string) => {
      button.textContent = words;
      window.setTimeout(() => (button.textContent = shellWords.shareResult), 1600);
    };
    try {
      // A phone's own sheet of places to send it; elsewhere, the clipboard.
      if (touch && navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        done(shellWords.copied);
      }
    } catch (error) {
      // Put aside by the player: nothing to say. Refused by the browser: the words are shown, to copy by hand.
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (!overlay.querySelector(".gs-shared")) button.after(el("pre", "gs-shared", text));
    }
  };

  const load = (next: number) => {
    // A day's board opened again after midnight is the new day's.
    if (day !== null && !heldDay) {
      day = today();
      next = levelOf(day);
    }
    clearTimeout(timer);
    stopClock();
    stopWalking();
    pending = [];
    index = next;
    picker.value = String(index);
    session = begin(levels[index]!);
    refresh(true);
    // In a frame of somebody else's page (an assistant's conversation) the keyboard is not taken before the player
    // has touched the game: a browser refuses that, and says so.
    if (window.self === window.top || navigator.userActivation?.isActive) canvas.focus();
  };

  // Real-time games: the clock starts with the player's first input and stops with the level.
  // Each tick carries the direction being held, so the input log alone replays the play.
  const clock = game.clock;
  const aims = game.controls.aim === true;
  // Where the pointer is on the page. What it points at on the map is worked out on each tick, not when it last
  // moved: under a camera that scrolls, a finger held still points at a new place every tick.
  let aim: { x: number; y: number } | null = null;
  const aimed = (): Cell | null => (aim ? renderer.pointAt(aim.x, aim.y) : null);
  // What each pad holds: the directions down, the last one last, and one tapped and let go since the last tick.
  const sticks = new Map<string, { held: string[]; tapped: string | null }>();
  for (const name of [DPAD, ...Object.keys(game.controls.pads ?? {})]) sticks.set(name, { held: [], tapped: null });
  const stickDir = (name: string): string | null => sticks.get(name)!.held.at(-1) ?? sticks.get(name)!.tapped;
  // Every direction the first pad holds, oldest first; one tapped and let go counts for its tick.
  const stickHeld = (name: string): string[] => {
    const stick = sticks.get(name)!;
    return stick.held.length > 0 ? [...stick.held] : stick.tapped ? [stick.tapped] : [];
  };
  const holding = new Set<string>();
  // Looking round (`controls.look`): how far the player has turned since the last tick, in radians, and the button
  // the mouse's own holds while the game has the mouse.
  const looks = game.controls.look !== undefined;
  /** Whether the player looks round right now: not while the game's `look.when` fails (a map is open). */
  const looking = (): boolean => looks && lookingOf(game, session.state);
  /** The buttons the mouse's own hold while the game has the mouse: its main one, and its other (right) one. */
  const triggers = new Map<number, string>();
  if (typeof game.controls.look === "object") {
    if (game.controls.look.button !== undefined) triggers.set(0, game.controls.look.button);
    if (game.controls.look.second !== undefined) triggers.set(2, game.controls.look.second);
  }
  /** Those of them the mouse holds now. */
  const squeezed = new Set<string>();
  const unsqueeze = (name: string): void => {
    if (!squeezed.delete(name) || !holding.delete(name)) return;
    if (game.controls.buttons?.[name]?.release) send({ type: "input.release", name });
  };
  let turned = 0;
  let running = false;
  let ticker = 0;
  /** When the next tick is due, and when the one being sent was, by the page's clock (performance.now), in milliseconds. */
  let due = 0;
  let tickDue: number | null = null;
  const stopClock = () => {
    clearTimeout(ticker);
    running = false;
    for (const stick of sticks.values()) {
      stick.held.length = 0;
      stick.tapped = null;
    }
    holding.clear();
    turned = 0;
    // The mouse goes back to the page: there is a result to read, or another game to choose.
    if (document.pointerLockElement === canvas) document.exitPointerLock();
  };
  const startClock = () => {
    if (!clock || running || session.state.outcome) return;
    running = true;
    // Ticks are due at even steps of the page's clock, and each timer is set for the next one due: a timer that fires
    // late, or a rate that no whole number of milliseconds fits, makes one tick late and not every tick after it. What
    // is played in time with the ticks (a tune) then keeps the tempo it was written in.
    const period = 1000 / clock.ticksPerSecond;
    due = performance.now() + period;
    const wait = () => (ticker = window.setTimeout(beat, Math.max(0, due - performance.now())));
    const beat = () => {
      const now = performance.now();
      // A page that was away or busy for long does not rush through what it missed: that time is let go.
      if (session.state.outcome || document.hidden) due = now + period;
      // The one tick due now is still played: a machine that takes longer over every picture than that much time
      // would otherwise never play a tick at all, and the game would stand still.
      else if (now - due > MAX_LATE_TICKS * period) due = now;
      while (running && !session.state.outcome && due <= now) {
        tickDue = due;
        due += period;
        // A key tapped and let go between two ticks still counts for the next one.
        // Buttons being held go along too, so a rule can tell a tap from a long press (a higher jump).
        send({
          type: "tick",
          dir: stickDir(DPAD),
          // Every direction held, oldest first: two at once is a diagonal, for a game that moves by its own arithmetic.
          ...(game.controls.dpad ? { held: stickHeld(DPAD) } : {}),
          // Each player's own direction, by the name of the pad.
          ...(game.controls.pads ? { dirs: Object.fromEntries(Object.keys(game.controls.pads).map((name) => [name, stickDir(name)])) } : {}),
          ...(game.controls.buttons ? { buttons: Object.fromEntries([...holding].map((name) => [name, true])) } : {}),
          // Rounded, so that a recorded play is short and the same on every screen.
          ...(aims ? { pointer: aim ? fine(aimed()!) : null, pointerDown: down !== null } : {}),
          ...(looks ? { look: Math.round(Math.max(-3, Math.min(3, turned)) * 4096) / 4096 } : {}),
        });
        tickDue = null;
        turned = 0;
        for (const stick of sticks.values()) stick.tapped = null;
      }
      if (session.state.outcome) stopClock();
      else if (running) wait();
    };
    wait();
  };
  const press = (name: string) => {
    startClock();
    send({ type: "input.button", name });
    canvas.focus();
  };

  // A play the site holds: each input is sent in its turn, and what comes back is what is shown.
  let asking: Promise<void> = Promise.resolve();
  let gone = false;
  const sendHeld = (input: GameEvent) => {
    // The one play there is: nothing is taken back, and it is not begun again.
    if (input.type === "input.restart" || input.type === "input.undo") return;
    const of = day!;
    asking = asking.then(async () => {
      if (gone || day !== of || session.state.outcome) return;
      const answer = await options
        .held!.send(of, input)
        .catch(() => ({ error: shellWords.siteUnreachable }) as { error: string; day?: string; state?: GameState });
      if (gone || day !== of) return;
      if ("error" in answer) {
        // Past midnight the day asked for is over: today's is begun.
        if (answer.day !== undefined) return enterDay();
        if (answer.state) {
          heldState = session.state = answer.state;
          refresh();
        }
        return notify([answer.error]);
      }
      heldState = session.state = answer.state;
      const earned = answer.points && answer.points.earned > 0 ? [shellWords.dayPoints(answer.points.earned, answer.points.total)] : [];
      notify([...answer.toasts, ...earned]);
      if (answer.shake > 0) renderer.shake(answer.shake);
      sound(answer.sounds, 0);
      if (answer.changed) refresh();
      else music();
    });
  };
  /** Begins the day's held play as the site says it stands; where there is none to begin, says so by its answer. */
  let enterDay: () => Promise<void> = async () => undefined;

  const send = (input: GameEvent) => {
    flush();
    touchedNow();
    // A message answered, or a play begun again: the line shown after it is another, even with the same words.
    if (input.type === "input.confirm" || input.type === "input.choose" || input.type === "input.restart") {
      saying = "";
      // (Reading on by itself begins again with the line that comes.)
      window.clearTimeout(autoTimer);
      autoFor = "";
      // (And its words are written out again, though they be the same.)
      wrote(false);
      written = "";
    }
    if (heldDay && day !== null) return sendHeld(input);
    // Starting over a game that is dealt anew is a new deal, not the same cards again.
    if (input.type === "input.restart" && game.random === "fresh") return load(index);
    const before = session.state;
    const result = session.send(input);
    if (result.error) console.error(`MulmoGameScript: ${result.error}`);
    notify(result.toasts);
    for (const pop of result.pops) renderer.pop(pop);
    if (result.shake > 0) renderer.shake(result.shake);
    warped = result.warped;
    if (clock) {
      // No step-by-step playback in real time: the next tick is already on its way.
      // What a tick sounds is set on the sound card's own clock, a moment after the tick was due — not "now", which is
      // whenever the timer got round to it. Notes played tick by tick are then evenly spaced, however unevenly the ticks ran.
      sound(result.sounds, tickDue === null ? 0 : Math.max(0, tickDue + TICK_SOUND_MS - performance.now()) / 1000, result.tuned);
      if (result.changed || input.type === "input.restart") refresh(input.type === "input.restart");
      return;
    }
    if (result.frames.length > 0) {
      pending = [...result.frames];
      tunedNow = result.tuned ?? [];
      let begun = 0;
      for (const frame of pending) {
        starts.set(frame, begun);
        begun += frame.sounds.length;
      }
      playNext(before);
      return;
    }
    sound(result.sounds, 0, result.tuned);
    if (result.changed) refresh(input.type === "input.restart");
    else music();
  };

  // Undo and Restart: in the bar below, or small over the picture where the game put them.
  const tools = game.controls.tools ? placed.get(game.controls.tools)!.buttons : buttons;
  const tool = game.controls.tools ? "gs-button gs-size-small" : "gs-button";
  if (game.controls.undo) {
    const undo = el("button", tool, shellWords.undo(touch));
    undo.onclick = () => send({ type: "input.undo" });
    tools.append(undo);
  }
  /** A button let go, by a key or on screen: with `release`, the game hears of it. */
  const letGo = (name: string) => {
    if (!holding.delete(name)) return;
    if (game.controls.buttons?.[name]?.release) send({ type: "input.release", name });
  };
  for (const name of Object.keys(game.controls.buttons ?? {})) {
    // Its words are written when the state is shown: under a finger the name is enough; with a keyboard the key is worth showing.
    const declared = game.controls.buttons![name]!;
    const node = el(
      "button",
      `gs-button gs-action gs-size-${declared.size ?? "medium"}${declared.shape ? ` gs-shape-${declared.shape}` : ""}${declared.turned ? " gs-turned" : ""}`,
    );
    if (declared.color) node.style.setProperty("--gs-button", declared.color);
    // Held on screen as on the keyboard: down presses it, up lets it go.
    node.onpointerdown = (event) => {
      node.setPointerCapture(event.pointerId);
      holding.add(name);
      press(name);
    };
    node.onpointerup = node.onpointercancel = () => letGo(name);
    node.oncontextmenu = (event) => event.preventDefault();
    buttonNodes.set(name, node);
    // A player's button waits for that player's pad, made below; any other is where the game put it over the picture, or in the bar below.
    if (declared.pad === undefined) (declared.place ? placed.get(declared.place)!.buttons : buttons).append(node);
  }
  if (game.controls.restart) {
    const restart = el("button", tool, shellWords.restart(touch));
    restart.onclick = () => {
      stopClock();
      send({ type: "input.restart" });
    };
    tools.append(restart);
  }
  // Sound on or off, music included: only a game that makes a sound has it, and the browser keeps the choice. It is
  // the shell's, like the list of levels, and sits beside that: among a game's own buttons it would crowd a phone.
  if (Object.keys(game.sounds ?? {}).length > 0) {
    const sound = el("button", "gs-sound");
    const shown = () => {
      // A note, struck through when off.
      sound.textContent = "♪";
      sound.classList.toggle("gs-off", quiet());
      sound.setAttribute("aria-label", shellWords.sound(quiet()));
      sound.title = shellWords.sound(quiet());
      sound.setAttribute("aria-pressed", String(!quiet()));
      root.dataset.quiet = String(quiet());
    };
    sound.onclick = () => {
      setQuiet(!quiet());
      shown();
      if (voiced) say();
    };
    shown();
    corner.append(sound);
  }
  // Voice on or off: only a game with spoken lines has it, on a page that offers the voice (`voiceOffered`: off, with
  // no button, anywhere else). There it is on unless the player turned it off; the model that speaks is fetched when
  // the game is opened, and the button shows how far that is.
  const heard = () => {
    const { state, progress, said, left, of, by, via } = voicing();
    // For an automated check: how the voice stands, what makes it, and how many lines it has said.
    root.dataset.voice = state;
    if (by) root.dataset.voiceBy = by;
    if (via) root.dataset.voiceVia = via;
    root.dataset.said = String(said);
    return { state, progress, left, of, by };
  };
  if (voiced) heard();
  if (voiced && voiceOffered()) {
    const voice = el("button", "gs-voice");
    voice.textContent = "🗣";
    // What the voice is busy with, said in words beside the button: the model on its way, then the lines being made.
    const busy = el("span", "gs-voicing");
    busy.setAttribute("role", "status");
    const shown = () => {
      const { state, progress, left, of, by } = heard();
      // Which makes them is said too: on a graphics processor a line takes a moment, without one several seconds.
      const how = by === "webgpu" ? " (GPU)" : by === "wasm" ? " (CPU)" : "";
      busy.textContent =
        state === "loading" && progress < 1
          ? shellWords.loadingModel(Math.round(progress * 100))
          : (state === "loading" || state === "ready") && left > 0
            ? shellWords.generatingVoices(Math.max(0, of - left), of, how)
            : state === "off" && voiceFell()
              ? shellWords.voiceFell
              : "";
      if (voiceFell()) root.dataset.voiceFell = "1";
      else delete root.dataset.voiceFell;
      const label =
        state === "off"
          ? shellWords.voiceOff
          : state === "loading"
            ? shellWords.voiceGettingReady(Math.round(progress * 100))
            : state === "failed"
              ? shellWords.voiceUnavailable
              : shellWords.voiceOn;
      voice.classList.toggle("gs-off", state === "off" || state === "failed");
      voice.classList.toggle("gs-loading", state === "loading");
      voice.style.setProperty("--gs-arrived", `${Math.round(progress * 100)}%`);
      voice.setAttribute("aria-label", label);
      voice.title = label;
      voice.setAttribute("aria-pressed", String(state !== "off"));
    };
    voice.onclick = () => {
      setVoiceOff(!voiceOff());
      touchedNow();
      // Turned off, the lines still to be made were given up: turned on again, they are asked for anew.
      ahead = "";
      say();
    };
    voiceWatchers.add(shown);
    disposals.push(() => voiceWatchers.delete(shown), hush, drop);
    shown();
    corner.prepend(busy);
    corner.append(voice);
  }
  if (voiced) {
    // Reading on by itself, on or off: off unless the reader asked for it, here or in another story.
    const autoButton = el("button", "gs-auto", shellWords.auto);
    const autoShown = () => {
      autoButton.classList.toggle("gs-on", auto);
      autoButton.setAttribute("aria-pressed", String(auto));
      autoButton.title = shellWords.autoTitle(auto);
      root.dataset.auto = String(auto);
    };
    autoButton.onclick = () => {
      auto = !auto;
      try {
        localStorage.setItem(AUTO_KEY, auto ? "1" : "0");
      } catch {
        // (Kept for this visit only.)
      }
      autoShown();
      window.clearTimeout(autoTimer);
      if (!auto) return;
      // Asking for it is a touch: the line shown is said now if it was waiting for one, and read on from when it ends
      // — or from now, if it was heard already or is not spoken.
      touchedNow();
      const before = saying;
      say();
      if (saying !== before) return;
      if (saying === "") onward(readingTime(session.state.messages[0]?.text ?? ""));
      else if (heardLine === saying) onward(AFTER_A_LINE);
    };
    autoShown();
    corner.append(autoButton);
    disposals.push(() => window.clearTimeout(autoTimer));
    // The model and the first lines are on their way from here on, whether or not anything was touched yet.
    makeAhead();
  }
  picker.onchange = () => load(Number(picker.value));
  // A day the site holds: its button is there once the site has said it holds one, and leads to signing in for
  // anybody it does not know — the day's play is somebody's.
  if (daily && heldDay) {
    const button = el("button", "gs-daily", shellWords.daily);
    button.hidden = true;
    let free = index;
    let signIn: string | null = null;
    const shown = () => {
      const on = day !== null;
      button.setAttribute("aria-pressed", String(on));
      button.classList.toggle("gs-on", on);
      button.textContent = signIn === null ? shellWords.daily : shellWords.dailySignIn;
      button.title = signIn !== null ? shellWords.heldSignInTitle : on ? shellWords.heldOnTitle(dailyName()) : shellWords.heldOffTitle;
      picker.hidden = on || levels.length < 2;
    };
    const took = (play: Awaited<ReturnType<Held["open"]>>, begin: boolean) => {
      if (gone) return;
      button.hidden = play === null;
      signIn = play !== null && "signIn" in play ? play.signIn : null;
      if (play !== null && !("signIn" in play) && begin) {
        if (day === null) free = index;
        heldState = play.state;
        day = play.day;
        load(daily.level);
      }
      shown();
    };
    const asked = () => options.held!.open().catch(() => null);
    enterDay = async () => took(await asked(), true);
    button.onclick = () => {
      if (signIn !== null) return window.location.assign(signIn);
      if (day === null) return void enterDay();
      day = null;
      load(free);
      shown();
    };
    corner.prepend(button);
    void asked().then((play) => took(play, options.daily === true));
  } else if (daily) {
    const button = el("button", "gs-daily", shellWords.daily);
    let free = index;
    const shown = () => {
      const on = day !== null;
      button.setAttribute("aria-pressed", String(on));
      button.classList.toggle("gs-on", on);
      button.title = on ? shellWords.dailyOnTitle(dailyName()) : shellWords.dailyOffTitle;
      button.setAttribute("aria-label", on ? shellWords.dailyOnLabel(dailyName()) : shellWords.dailyOffLabel);
      picker.hidden = on || levels.length < 2;
    };
    button.onclick = () => {
      if (day === null) {
        free = index;
        day = today();
        load(levelOf(day));
      } else {
        day = null;
        load(free);
      }
      shown();
    };
    shown();
    corner.prepend(button);
  }

  const typable = typedKeys(game.controls.typing);
  const onKey = (event: KeyboardEvent) => {
    // Words being typed somewhere are not the game's, neither a letter of them nor their Enter: a name for the board,
    // and anything the page around the game lets people write (a comment).
    const at = event.target;
    const writing =
      at instanceof HTMLSelectElement ||
      at instanceof HTMLInputElement ||
      at instanceof HTMLTextAreaElement ||
      (at instanceof HTMLElement && at.isContentEditable);
    // Nor is anything pressed inside a dialog the page has opened over the game: its Enter is its button's.
    if (at instanceof Element && at.closest("dialog[open]")) return;
    if (event.metaKey || event.ctrlKey || event.altKey || writing) return;
    if (session.state.messages.length > 0 && event.key !== "r") {
      stopWalking();
      answer(event.key);
      event.preventDefault();
      return;
    }
    // Typing comes first: in a word game 'w' is a letter, not a step up.
    const typed = event.key === "Enter" ? "enter" : event.key === "Backspace" ? "backspace" : event.key.toLowerCase();
    if (typable.includes(typed)) {
      // Against a clock a key is a press, made once: held down, it does not go on typing.
      if (!(clock && event.repeat)) {
        startClock();
        send({ type: "input.key", key: typed });
      }
      event.preventDefault();
      return;
    }
    const steer = steers.get(event.key);
    const button = Object.entries(game.controls.buttons ?? {}).find(([, b]) => b.keys?.includes(event.key))?.[0];
    // A button may claim an arrow key (Up to jump or to turn a piece); it then no longer steers.
    if (button) {
      holding.add(button);
      if (!event.repeat) press(button);
    } else if (steer) {
      if (!event.repeat || clock) dirDown(steer.dir, steer.stick);
    } else if ((event.key === "z" || event.key === "u" || event.key === "Backspace") && game.controls.undo) send({ type: "input.undo" });
    else if (event.key === "r" && game.controls.restart) {
      stopClock();
      send({ type: "input.restart" });
    } else return;
    event.preventDefault();
  };
  let walking: string | null = null;
  let walker = 0;
  const stopWalking = () => {
    clearInterval(walker);
    walking = null;
  };
  // Which key steers which pad. The one pad of `dpad` has the arrows and W A S D, less the sets the named pads took;
  // a named pad hears its letters in capitals too, so that Shift or Caps Lock under another hand does not stop it.
  const steers = new Map<string, { stick: string; dir: string }>();
  if (game.controls.dpad) for (const [key, dir] of Object.entries(KEYS)) steers.set(key, { stick: DPAD, dir });
  for (const [name, declared] of Object.entries(game.controls.pads ?? {})) {
    if (!declared.keys) continue;
    KEY_SETS[declared.keys].forEach((key, i) => {
      const steer = { stick: name, dir: ["up", "left", "down", "right"][i]! };
      steers.set(key, steer);
      if (key.length === 1) steers.set(key.toUpperCase(), steer);
    });
  }
  /** A direction pressed, by a key or by a pad on screen. */
  const dirDown = (dir: string, name = DPAD): void => {
    if (clock) {
      const stick = sticks.get(name)!;
      if (!stick.held.includes(dir)) stick.held.push(dir);
      stick.tapped = dir;
      startClock();
      return;
    }
    // Our own repeat while it is held, so walking has one steady pace on every machine.
    stopWalking();
    walking = dir;
    send({ type: "input.move", dir });
    walker = window.setInterval(
      () => (session.state.messages.length > 0 || session.state.outcome ? stopWalking() : send({ type: "input.move", dir })),
      WALK_MS,
    );
  };
  const dirUp = (dir: string, name = DPAD): void => {
    if (name === DPAD && dir === walking) stopWalking();
    const { held } = sticks.get(name)!;
    if (held.includes(dir)) held.splice(held.indexOf(dir), 1);
  };
  /** The four keys of a cross on screen. Each finger is a pointer of its own, so two crosses can be held at once. */
  const cross = (box: HTMLElement, name: string): void => {
    for (const [dir, arrow] of [
      ["up", "▲"],
      ["left", "◀"],
      ["right", "▶"],
      ["down", "▼"],
    ] as const) {
      const key = el("button", `gs-pad-key gs-pad-${dir}`, arrow);
      key.setAttribute("aria-label", name === DPAD ? dir : `${name} ${dir}`);
      key.onpointerdown = (event) => {
        event.preventDefault();
        key.setPointerCapture(event.pointerId);
        // While a question shows, the pad moves through its choices.
        if (session.state.messages.length > 0) return answer(dir === "up" ? "ArrowUp" : dir === "down" ? "ArrowDown" : "Enter");
        dirDown(dir, name);
      };
      key.onpointerup = key.onpointercancel = () => dirUp(dir, name);
      key.oncontextmenu = (event) => event.preventDefault();
      box.append(key);
    }
  };
  cross(pad, DPAD);
  // The pads of several players, each at its own place over the picture, with that player's button in the middle of the cross.
  for (const [name, declared] of Object.entries(game.controls.pads ?? {})) {
    const stick = el("div", "gs-stick");
    stick.dataset.pad = name;
    if (declared.color) stick.style.setProperty("--gs-pad", declared.color);
    const keys = el("div", "gs-pad");
    cross(keys, name);
    const own = el("div", "gs-stick-button");
    for (const [button, node] of buttonNodes) if (game.controls.buttons![button]!.pad === name) own.append(node);
    stick.append(keys, own);
    stickNodes.set(name, stick);
    placed.get(declared.place)!.buttons.append(stick);
  }
  const onKeyUp = (event: KeyboardEvent) => {
    const steer = steers.get(event.key);
    if (steer) dirUp(steer.dir, steer.stick);
    for (const [name, button] of Object.entries(game.controls.buttons ?? {})) if (button.keys?.includes(event.key)) letGo(name);
  };
  window.addEventListener("keydown", onKey);
  window.addEventListener("keyup", onKeyUp);

  const holds = (cell: Cell, type: string | undefined) => session.state.entities.some((e) => (!type || e.type === type) && covers(e, cell));
  /** How long the pointer stays down on a cell before it is a hold rather than a click. */
  const HOLD_MS = 450;
  let down: { x: number; y: number; cell: Cell | null; path: Cell[]; held: boolean; from: Cell; carried: number[] | null } | null = null;
  /** A place in the units of `pos`, rounded so that a recorded play is short and the same on every screen. */
  const fine = (point: Cell): Cell => ({ x: Math.round(point.x * 64) / 64, y: Math.round(point.y * 64) / 64 });
  let holdTimer = 0;
  // Looking round: radians turned for each pixel the mouse, or a finger, moves sideways.
  const LOOK_MOUSE = 0.0026;
  const LOOK_TOUCH = 0.007;
  let lookFrom: { id: number; x: number } | null = null;
  const lookDown = (event: PointerEvent): void => {
    if (session.state.outcome) return;
    startClock();
    if (event.pointerType !== "mouse") {
      // A finger on the picture turns by being dragged.
      lookFrom = { id: event.pointerId, x: event.clientX };
      // Kept even when the finger leaves the picture; a pointer the browser no longer knows is simply not kept.
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        /* nothing to keep */
      }
    } else if (document.pointerLockElement !== canvas) {
      // The first click gives the mouse to the game; Escape takes it back.
      void Promise.resolve(canvas.requestPointerLock()).catch(() => undefined);
    } else squeeze(event);
    canvas.focus();
  };
  // Which of the mouse's buttons are down, read from the event itself: a second button pressed while the first is
  // held comes as a move and not as a press, and the one let go first as a move too.
  const squeeze = (event: PointerEvent): void => {
    if (event.pointerType !== "mouse") return;
    for (const [button, name] of triggers) {
      const isDown = (event.buttons & (button === 0 ? 1 : 2)) !== 0;
      if (!isDown) unsqueeze(name);
      else if (!holding.has(name)) {
        holding.add(name);
        squeezed.add(name);
        send({ type: "input.button", name });
      }
    }
  };
  const lookUp = (event: PointerEvent): void => {
    if (lookFrom?.id === event.pointerId) lookFrom = null;
    if (document.pointerLockElement === canvas || squeezed.size > 0) squeeze(event);
  };
  // The mouse taken back (Escape, another window) lets go of the trigger too: the button may be let go where the
  // picture no longer hears of it, and a gun must not go on firing by itself.
  const lockLost = (): void => {
    if (document.pointerLockElement !== canvas) for (const name of [...squeezed]) unsqueeze(name);
  };
  if (looks) document.addEventListener("pointerlockchange", lockLost);
  const lookMove = (event: PointerEvent): void => {
    if (document.pointerLockElement === canvas) {
      turned += event.movementX * LOOK_MOUSE;
      squeeze(event);
    } else if (lookFrom?.id === event.pointerId) {
      turned += (event.clientX - lookFrom.x) * LOOK_TOUCH;
      lookFrom.x = event.clientX;
    }
  };
  canvas.onpointerdown = (event) => {
    if (looking()) return lookDown(event);
    // Only the main button clicks and drags; the right one is a hold (see oncontextmenu).
    if (event.button !== 0) return;
    const cell = renderer.cellAt(event.clientX, event.clientY);
    const from = renderer.pointAt(event.clientX, event.clientY);
    // What a drop would carry: the entity under the pointer, if the game takes drops and lets that one be picked up,
    // and whatever the game says travels with it.
    const under = game.controls.drop && session.state.messages.length === 0 ? renderer.entityNear(from, game.controls.drop.on) : null;
    const taken = under === null ? [] : carriedOf(game, session.state, under);
    const carried = taken.length > 0 ? taken : null;
    const press = { x: event.clientX, y: event.clientY, cell, path: cell ? [cell] : [], held: false, from, carried };
    down = press;
    canvas.setPointerCapture(event.pointerId);
    if (aims) {
      aim = { x: event.clientX, y: event.clientY };
      startClock();
    }
    const { pointer } = game.controls;
    clearTimeout(holdTimer);
    // With `press` the cell is chosen as the pointer goes down, not when it is let go: it is judged by its moment.
    if (typeof pointer === "object" && pointer.press) {
      down = null;
      if (cell && holds(cell, pointer.on) && session.state.messages.length === 0) {
        startClock();
        send({ type: "input.select", cell });
      }
      return;
    }
    if (typeof pointer === "object" && pointer.hold && cell && holds(cell, pointer.on)) {
      holdTimer = window.setTimeout(() => {
        if (down !== press) return;
        press.held = true;
        send({ type: "input.hold", cell });
      }, HOLD_MS);
    }
  };
  canvas.onpointermove = (event) => {
    if (looking() || lookFrom) return lookMove(event);
    if (aims) aim = { x: event.clientX, y: event.clientY };
    if (!down) return;
    // A hold is a pointer that stays where it went down.
    if (Math.hypot(event.clientX - down.x, event.clientY - down.y) >= 12) clearTimeout(holdTimer);
    if (down.carried !== null) {
      const at = renderer.pointAt(event.clientX, event.clientY);
      renderer.carry({ ids: down.carried, dx: at.x - down.from.x, dy: at.y - down.from.y });
    }
    const crossed = down.path.length;
    extend(down.path, renderer.cellAt(event.clientX, event.clientY));
    // A path is only acted on when the pointer is let go: until then the cells it has crossed are marked.
    const { drag } = game.controls;
    if (drag?.path && down.path.length > crossed && down.cell && holds(down.cell, drag.on)) renderer.trace(down.path);
  };
  /**
   * Adds the cells from the end of a path to `cell`, one step at a time: the pointer is only seen
   * now and then, and a fast drag must not leave cells out.
   */
  const extend = (path: Cell[], cell: Cell | null): void => {
    let last: Cell | undefined = path.at(-1);
    if (!cell || !last) return;
    // A place need not be a whole cell (a tile laid between two): a step of less than one lands on the place itself,
    // so the walk always arrives, whatever the two ends are.
    const toward = (from: number, to: number): number => (Math.abs(to - from) <= 1 ? to : from + Math.sign(to - from));
    while (last.x !== cell.x || last.y !== cell.y) {
      const dx: number = cell.x - last.x;
      const dy: number = cell.y - last.y;
      const next: Cell = Math.abs(dx) >= Math.abs(dy) ? { x: toward(last.x, cell.x), y: last.y } : { x: last.x, y: toward(last.y, cell.y) };
      path.push(next);
      last = next;
    }
  };
  // A right click is the mouse's long press.
  canvas.oncontextmenu = (event) => {
    event.preventDefault();
    if (looking()) return;
    const { pointer } = game.controls;
    const cell = renderer.cellAt(event.clientX, event.clientY);
    if (typeof pointer === "object" && pointer.hold && cell && holds(cell, pointer.on)) send({ type: "input.hold", cell });
  };
  canvas.onpointerleave = () => {
    if (!down) aim = null;
  };
  canvas.onpointerup = (event) => {
    if (looking() || lookFrom || squeezed.size > 0) return lookUp(event);
    clearTimeout(holdTimer);
    if (!down) return;
    const dx = event.clientX - down.x;
    const dy = event.clientY - down.y;
    const { cell, path, held: wasHeld, from, carried } = down;
    down = null;
    renderer.carry(null);
    renderer.trace(null);
    if (carried !== null && Math.hypot(dx, dy) >= 12) {
      startClock();
      return void send({ type: "input.drop", from: fine(from), to: fine(renderer.pointAt(event.clientX, event.clientY)) });
    }
    extend(path, renderer.cellAt(event.clientX, event.clientY));
    // A finger lifted is no longer anywhere; a mouse still is.
    if (aims && event.pointerType !== "mouse") aim = null;
    if (wasHeld) return;
    const { pointer, drag, dpad } = game.controls;
    if (drag?.path) {
      if (cell && path.length >= 2 && holds(cell, drag.on)) return void send({ type: "input.path", cells: path });
    }
    if (Math.hypot(dx, dy) < 12) {
      if (pointer && cell && holds(cell, pointer === true ? undefined : pointer.on)) send({ type: "input.select", cell });
      return;
    }
    const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up";
    if (drag && cell && holds(cell, drag.on) && (drag.dirs ?? ["up", "down", "left", "right"]).includes(dir as "up")) send({ type: "input.drag", cell, dir });
    else if (dpad && clock) {
      // A swipe in a game with a clock is a key tapped: it starts the clock and travels in the next tick.
      sticks.get(DPAD)!.tapped = dir;
      startClock();
    } else if (dpad) send({ type: "input.move", dir });
  };

  load(index);
  // The play just laid out is the first: the next one is dealt by chance.
  given = undefined;
  return {
    session: () => session,
    dispose: () => {
      gone = true;
      wrote(false);
      measured.disconnect();
      clearTimeout(timer);
      stopClock();
      stopWalking();
      watchers.delete(made);
      document.removeEventListener("pointerlockchange", lockLost);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
      stopMusic();
      for (const dispose of disposals) dispose();
      renderer.dispose();
      container.replaceChildren();
    },
  };
}
