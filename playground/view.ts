// A game played inside an assistant's conversation: the view of the MCP server's tools (MCP Apps). The host — ChatGPT,
// Claude — shows this page in a frame and hands it the result of play_game, share_game or show_game; the game in it
// is put on the page exactly as on the site, checked again and with no picture fetched for it.
import { App } from "@modelcontextprotocol/ext-apps/app-with-deps";
import { copier, el, playBundle, problemsOf, t, type Bundle } from "./share.ts";
import type { Player } from "../src/player.ts";

type Play = Bundle & { title?: string; id?: string; address?: string; author?: string };

const bar = document.getElementById("bar")!;
const stage = document.getElementById("stage")!;
const app = new App({ name: "mulmogames-play", version: "1.0.0" }, {}, { autoResize: true });
let player: Player | undefined;
let shownFor = "";

const say = (words: string, list: string[] = []): void => {
  player?.dispose();
  player = undefined;
  const box = el("div", "sh-message");
  box.id = "message";
  box.append(el("p", "", words));
  if (list.length > 0) {
    const items = el("ul");
    for (const item of list) items.append(el("li", "", item));
    box.append(items);
  }
  stage.replaceChildren(box);
};

/** How tall the view is: what the host gives it, or a height of its own where the host lets it choose. */
function fit(): void {
  const context = app.getHostContext();
  const room = context?.containerDimensions as { height?: number; maxHeight?: number } | undefined;
  const full = context?.displayMode === "fullscreen";
  const height = room?.height ?? (full ? window.innerHeight : Math.min(560, room?.maxHeight ?? 560));
  document.body.style.setProperty("--view-height", `${Math.max(320, height)}px`);
}

function show(play: Play): void {
  // The same game told twice (its input, then its result) is put up once — unless signed asset URLs arrived in the result.
  const mark = JSON.stringify([play.id ?? null, play.game, play.levels, play.assets ?? null]);
  if (mark === shownFor) return headline(play);
  shownFor = mark;
  headline(play);
  const problems = problemsOf(play);
  if (problems.length > 0) return say(t("broken"), problems);
  player?.dispose();
  player = playBundle(stage, play);
  document.body.dataset.shown = play.title ?? "";
}

/** The game's own documents over the game, as text: the proof that what is played is data, and a way to take it. */
function source(play: Play): void {
  const open = document.getElementById("data");
  if (open) return open.remove();
  const written = JSON.stringify({ game: play.game, levels: play.levels }, null, 2);
  const panel = el("div", "sh-data");
  panel.id = "data";
  const text = el("pre", "", written);
  panel.append(
    copier(t("copyData"), () => written, "sh-button sh-quiet"),
    text,
  );
  stage.append(panel);
}

function headline(play: Play): void {
  bar.replaceChildren();
  // Always said, whoever made it: what is on screen is played by MulmoGames (from a MulmoGameScript document), not a page the assistant wrote.
  const made = el("span", "sh-made", "MulmoGames");
  made.id = "made";
  made.title = t("madeWith");
  const see = el("button", "sh-button sh-quiet", t("source"));
  see.id = "source";
  see.type = "button";
  see.onclick = () => {
    source(play);
    see.textContent = t(document.getElementById("data") ? "hideSource" : "source");
  };
  bar.append(made, see);
  if (play.author) {
    const who = el("span", "sh-who", `${t("by")} ${play.author}`);
    who.id = "who";
    bar.append(who);
  }
  // Only an address of the web is ever opened, wherever it came from.
  if (play.address && /^https?:\/\//.test(play.address)) {
    const address = play.address;
    const open = el("button", "sh-button sh-quiet", t("open"));
    open.id = "open";
    open.onclick = () => void app.openLink({ url: address }).catch(() => window.open(address, "_blank", "noopener"));
    bar.append(el("span", "sh-notice", t("userMade")), open);
  }
  if ((app.getHostContext()?.availableDisplayModes as string[] | undefined)?.includes("fullscreen")) {
    const full = el("button", "sh-button sh-quiet", t("full"));
    full.id = "full";
    full.onclick = () =>
      void app.requestDisplayMode({ mode: app.getHostContext()?.displayMode === "fullscreen" ? "inline" : "fullscreen" }).catch(() => undefined);
    bar.append(full);
  }
}

const playIn = (value: unknown): Play | null => {
  const play = (value ?? {}) as Partial<Play>;
  return typeof play.game === "object" && play.game !== null && Array.isArray(play.levels) ? (play as Play) : null;
};

// What the assistant asked for: for play_game and share_game the game itself is in the arguments, before any result.
app.addEventListener("toolinput", (params) => {
  const play = playIn(params.arguments);
  if (play) show(play);
});
app.addEventListener("toolresult", (result) => {
  const meta = (result._meta ?? {}) as { play?: unknown };
  const structured = (result.structuredContent ?? {}) as { play?: unknown };
  // ChatGPT also keeps what only the view is to see where its own bridge has it.
  const kept = (window as unknown as { openai?: { toolResponseMetadata?: { play?: unknown } } }).openai?.toolResponseMetadata?.play;
  const play = playIn(meta.play) ?? playIn(structured.play) ?? playIn(kept);
  if (play) show(play);
  else if (result.isError && !player) say(t("notShown"));
});
app.addEventListener("hostcontextchanged", fit);
window.addEventListener("resize", fit);

say(t("waiting"));
app
  .connect()
  .then(fit)
  .catch(() => say(t("notShown")));
