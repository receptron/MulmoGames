// Making a game with an assistant: a request to copy, a place to paste the answer, the game checked and played at
// once, and a button that shares it. `?from=<id>` starts from a game somebody shared. `?kind=novel|rpg|game` is where
// somebody lands who was told they can make one too (PLAY_MAKE_SHARE_PLAN.md, 3.5): the way with ChatGPT first, in
// three steps, and the way by copying and pasting folded under it.
import { accountEnd, who as whoIsIn } from "./chrome.ts";
import { pointsOf } from "./points.ts";
import { languagePicker, markLanguage } from "./language.ts";
import { account, api, bundleIn, copier, el, heldKey, holdKey, playBundle, problemsOf, t, type Account, type Bundle, type Word } from "./share.ts";
import type { Player } from "../src/player.ts";

markLanguage();
const root = document.getElementById("page")!;
document.body.append(languagePicker());
const from = new URLSearchParams(location.search).get("from");
const KINDS = ["novel", "rpg", "game"] as const;
type Kind = (typeof KINDS)[number];
const askedKind = new URLSearchParams(location.search).get("kind");
/** The kind of work somebody came to make, when they came by "make your own": the page begins with ChatGPT then. */
const kind: Kind | null = from ? null : (KINDS.find((one) => one === askedKind) ?? null);
// What is made by hand — everything this page was before — is folded under the way with ChatGPT for somebody who came
// for that, and is the page itself otherwise.
const byHand = el("details", "sh-by-hand");
byHand.id = "by-hand";
const page: HTMLElement = kind ? el("div") : root;
// `#key=…`: a maker's key handed to this browser. It is kept and taken out of the address.
const handed = /^#key=([A-Za-z0-9]+)$/.exec(location.hash)?.[1];
if (handed) {
  holdKey(handed);
  history.replaceState(null, "", location.pathname + location.search);
}

const guideAt = `${location.origin}/authoring.md`;
const ANSWER = [
  'Answer with one JSON object in a code block and nothing else: { "game": <the game document>, "levels": [ <level documents> ] }.',
  "Give it its own name. One or two small levels that can be won. No image files: shapes and colours, and where pictures matter (a story's scenes and faces) pictures drawn in the script — `assets.sheets` with `draw`, as the guide tells. A role-playing game or a story is spoken: cast `voices` and write `yomi` (YomiScript) on its lines, as the guide tells. Give it quiet background music (a `jingle` looped by `music`). Write the game's texts in the language of the request.",
].join("\n");

// The site's name at the top left, who is signed in at the top right: as on every page of the site.
const top = el("div", "sh-top");
const heading = el("h1");
const home = el("a", "", "MulmoGames");
home.href = "/";
heading.append(home, ` · ${t("make")}`);
top.append(heading);
const whoIsHere = whoIsIn();
void whoIsHere.then((state) => {
  const right = accountEnd(state);
  if (right) top.append(right);
});
if (kind) {
  // Where the three steps go: the connector for this kind of work, where it is added, and the first thing to say.
  const WORDS_OF: Record<Kind, { title: Word; ask: Word; door: string; label: Word }> = {
    novel: { title: "startNovel", ask: "askNovel", door: "/mcp/novel", label: "kindNovel" },
    rpg: { title: "startRpg", ask: "askRpg", door: "/mcp/rpg", label: "kindRpg" },
    game: { title: "startGame", ask: "askGame", door: "/mcp", label: "kindGame" },
  };
  const mine = WORDS_OF[kind];
  heading.replaceChildren(home, ` · ${t(mine.title)}`);
  const start = el("section", "sh-start");
  start.id = "start";
  const kinds = el("div", "sh-kinds");
  for (const one of KINDS) {
    const link = el("a", `sh-button sh-small${one === kind ? " sh-chosen" : ""}`, t(WORDS_OF[one].label));
    link.id = `kind-${one}`;
    link.href = `/make?kind=${one}`;
    if (one === kind) link.setAttribute("aria-current", "page");
    kinds.append(link);
  }
  const step = (number: number, title: Word, ...parts: HTMLElement[]): HTMLElement => {
    const item = el("li", "sh-step");
    item.append(el("span", "sh-step-number", String(number)), el("h2", "", t(title)), ...parts);
    return item;
  };
  const address = el("code", "sh-address", `${location.origin}${mine.door}`);
  address.id = "start-address";
  const copyAddress = copier(t("copyAddress"), () => address.textContent!, "sh-button sh-main");
  copyAddress.id = "copy-address";
  const addressRow = el("div", "sh-row");
  addressRow.append(address, copyAddress);
  const ask = el("textarea", "sh-prompt sh-short");
  ask.id = "start-ask";
  ask.value = t(mine.ask);
  const copyAsk = copier(t("copyAsk"), () => ask.value, "sh-button sh-main");
  copyAsk.id = "copy-ask";
  const chat = el("a", "sh-button", t("openChatGPT"));
  chat.id = "open-chatgpt";
  chat.href = "https://chatgpt.com/";
  chat.target = "_blank";
  chat.rel = "noopener";
  const askRow = el("div", "sh-row");
  askRow.append(copyAsk, chat);
  // On a telephone the connector cannot be added (it is, on a computer): the page is sent on to oneself.
  const send = copier(t("copyPage"), () => location.href, "sh-button");
  send.id = "send-page";
  if (typeof navigator.share === "function") {
    send.textContent = t("sendPage");
    send.onclick = () => void navigator.share({ title: document.title, url: location.href }).catch(() => undefined);
  }
  const phone = el("p", "sh-hint sh-on-phone", `${t("onPhone")} `);
  phone.append(send);
  const steps = el("ol", "sh-steps");
  steps.append(
    step(1, "startStep1", addressRow),
    step(2, "startStep2", el("p", "sh-hint", t("startStep2Hint")), phone),
    step(3, "startStep3", el("p", "sh-hint", t("startStep3Hint")), ask, askRow),
  );
  start.append(el("p", "sh-lead", t("startLead")), kinds, steps);
  byHand.append(el("summary", "", t("byHand")), page);
  root.append(top, start, byHand);
  document.title = `${t(mine.title)} — MulmoGames`;
  // A site that signs nobody in shares nothing for ChatGPT either: there the way by hand is the way.
  void whoIsHere.then((state) => {
    if (state.signIn) return;
    start.hidden = true;
    byHand.open = true;
  });
  page.append(el("p", "sh-lead", t("makeLead")));
} else page.append(top, el("p", "sh-lead", t("makeLead")));
// Who is signed in, where the site has signing in: what they share is theirs by who they are, with no key.
let signedIn: Account | null = null;
const accountAt = el("div");
page.append(accountAt);
/** The key this browser shares with: none for somebody signed in. */
const sharingKey = () => (signedIn ? null : heldKey());

// ── 1. The request ──
page.append(el("h2", "", t("step1")));
let source: (Bundle & { title: string }) | null = null;
const basis = el("p", "sh-hint");
const idea = el("input");
idea.type = "text";
idea.id = "idea";
idea.placeholder = t(from ? "changeHint" : "ideaHint");
idea.setAttribute("aria-label", t(from ? "changeIdea" : "idea"));
const prompt = el("textarea", "sh-prompt");
prompt.id = "prompt";
prompt.readOnly = true;
/** The request: as it is copied, or — `brief` — as it is shown, with the game it starts from only named. */
const request = (guide?: string, brief = false): string => {
  const wanted = idea.value.trim() || idea.placeholder;
  const read = guide
    ? `This is the whole guide to MulmoGameScript, a language for small browser games written as data:\n\n${guide}\n\n`
    : `Read the guide at ${guideAt} — fetch it; it is the whole reference for MulmoGameScript, a language for small browser games written as data.\n`;
  return source
    ? `${read}Here is a game written in it:\n\n${brief ? `(the whole of "${source.title}" goes here when this is copied)` : JSON.stringify({ game: source.game, levels: source.levels })}\n\nChange it like this: ${wanted}\n${ANSWER}`
    : `${read}Then write an original small game in it: ${wanted}\n${ANSWER}`;
};
/** What is shown of both requests: made again whenever what is wanted changes. */
let showRequest = (): void => void (prompt.value = request(undefined, true));
idea.oninput = () => showRequest();
const whole = copier(t("copyWhole"), async () => request(await (await fetch("/authoring.md")).text()), "sh-button");
whole.id = "copy-whole";
const copy = copier(t("copyPrompt"), () => request(), "sh-button sh-main");
copy.id = "copy-prompt";
const copyRow = el("div", "sh-row");
copyRow.append(copy, whole, el("span", "sh-hint", t("copyWholeHint")));
// A work somebody shared is best made again where it was made: by an assistant the site's MCP server is connected to,
// which opens it by its address (show_game), keeps what is attached to it, and shares the new one as whoever is
// signed in there. The request for that is a few words and the address; the way by copying and pasting follows it.
let sourceAt = "";
const viaConnector = el("div", "sh-via");
viaConnector.hidden = true;
const connectorWords = el("textarea", "sh-prompt sh-short");
connectorWords.id = "connector-prompt";
connectorWords.readOnly = true;
const connectorRequest = (): string =>
  t("connectorAsk")
    .replace("{at}", sourceAt)
    .replace("{wanted}", idea.value.trim() || idea.placeholder);
const copyConnector = copier(t("copyConnector"), connectorRequest, "sh-button sh-main");
copyConnector.id = "copy-connector";
const connectorRow = el("div", "sh-row");
connectorRow.append(copyConnector);
const connectorAt = el("code", "", `${location.origin}/mcp/novel`);
connectorAt.id = "connector-address";
const connectorHint = el("p", "sh-hint", `${t("connectorHint")} `);
connectorHint.append(connectorAt);
const without = el("div", "sh-via");
without.hidden = true;
without.append(el("h3", "", t("withoutConnector")), el("p", "sh-hint", t("withoutConnectorHint")));
viaConnector.append(el("h3", "", t("viaConnector")), connectorWords, connectorRow, connectorHint);
page.append(basis, idea, viaConnector, without, prompt, copyRow);
showRequest = () => {
  prompt.value = request(undefined, true);
  connectorWords.value = connectorRequest();
};

// ── 2. The answer ──
page.append(el("h2", "", t("step2")));
const pasted = el("textarea");
pasted.id = "pasted";
pasted.placeholder = t("pasteHint");
pasted.spellcheck = false;
const check = el("button", "sh-button sh-main", t("check"));
check.id = "check";
const checkRow = el("div", "sh-row");
checkRow.append(check);
const verdict = el("div");
verdict.id = "verdict";
page.append(pasted, checkRow, verdict);

// ── 3. The game ──
const third = el("h2", "", t("step3"));
const stage = el("div", "sh-play");
stage.id = "stage";
const shareRow = el("div", "sh-row");
const name = el("input");
name.type = "text";
name.id = "name";
name.maxLength = 24;
name.placeholder = t("name");
name.style.maxWidth = "280px";
const share = el("button", "sh-button sh-main", t("share"));
share.id = "share";
shareRow.append(name, share);
const outcome = el("div");
outcome.id = "outcome";
const made = el("div");
made.hidden = true;
made.append(third, stage, shareRow, outcome);
page.append(made);

let player: Player | undefined;
let current: Bundle | null = null;

function refuse(problems: string[]): void {
  made.hidden = true;
  player?.dispose();
  player = undefined;
  current = null;
  const box = el("div", "sh-problems");
  box.id = "problems";
  const list = el("ul");
  for (const problem of problems) list.append(el("li", "", problem));
  const words = `The game has these problems. Mend them and answer with the whole corrected JSON object, in a code block and nothing else:\n${problems.map((p) => `- ${p}`).join("\n")}`;
  box.append(
    el("div", "", t("problems")),
    list,
    copier(t("copyProblems"), () => words),
  );
  verdict.replaceChildren(box);
}

async function tryOut(): Promise<void> {
  outcome.replaceChildren();
  const bundle = bundleIn(pasted.value);
  if (!bundle) return refuse([t("notJson")]);
  // It is loaded here first, so that a broken game is told at once; then the service plays it through.
  const here = problemsOf(bundle);
  if (here.length > 0) return refuse(here);
  check.disabled = true;
  const checked = await api("POST", "/check", bundle).catch(() => null);
  check.disabled = false;
  const told = checked?.status === 200 && Array.isArray(checked.body.problems) ? (checked.body.problems as string[]) : [];
  if (told.length > 0) return refuse(told);
  current = bundle;
  verdict.replaceChildren(el("div", "sh-fine", t("fine")));
  made.hidden = false;
  player?.dispose();
  player = playBundle(stage, bundle);
  third.scrollIntoView({ behavior: "smooth", block: "start" });
}
check.onclick = () => void tryOut();

share.onclick = async () => {
  if (!current) return;
  share.disabled = true;
  const answer = await api(
    "POST",
    "/games",
    { ...current, ...(name.value.trim() ? { name: name.value.trim() } : {}), ...(from ? { from } : {}) },
    sharingKey(),
  );
  share.disabled = false;
  if (answer.status !== 201) {
    const box = el("div", "sh-problems", String(answer.body.error ?? answer.status));
    box.id = "share-error";
    outcome.replaceChildren(box);
    return;
  }
  const address = `${location.origin}${String(answer.body.path)}`;
  const note = el("div", "sh-note");
  note.id = "shared";
  const link = el("a", "", address);
  link.href = address;
  link.id = "address";
  const row = el("div", "sh-row");
  row.append(copier(t("copyLink"), () => address));
  note.append(el("div", "", t("shared")), link, row);
  if (typeof answer.body.key === "string") {
    holdKey(answer.body.key);
    const keep = `${location.origin}/make#key=${answer.body.key}`;
    const kept = el("a", "", keep);
    kept.href = keep;
    kept.id = "key-link";
    note.append(el("p", "sh-hint", t("keyNote")), kept);
  }
  outcome.replaceChildren(note);
  void listMine();
};

// ── What this browser's key has shared ──
const mine = el("div");
mine.id = "mine";
page.append(mine);
async function listMine(): Promise<void> {
  const key = sharingKey();
  if (!key && !signedIn) return;
  const answer = await api("GET", "/owner", undefined, key).catch(() => null);
  const games = answer?.status === 200 ? (answer.body.games as { id: string; title: string }[]) : [];
  if (typeof answer?.body.name === "string") {
    name.value = answer.body.name;
    name.disabled = true;
  }
  if (games.length === 0) return mine.replaceChildren();
  const list = el("ul", "sh-list");
  for (const game of games) {
    const item = el("li");
    const link = el("a", "", game.title);
    // Its one address, so nothing is sent on: under their handle for somebody signed in.
    link.href = signedIn?.handle ? `/games/${signedIn.handle}/${game.id}` : `/p/${game.id}`;
    const down = el("button", "sh-button sh-quiet", t("takeDown"));
    down.onclick = async () => {
      if (!window.confirm(t("sure"))) return;
      await api("DELETE", `/games/${game.id}`, undefined, key);
      void listMine();
    };
    item.append(link, down);
    list.append(item);
  }
  mine.replaceChildren(el("h2", "", t("mine")), list);
}

async function start(): Promise<void> {
  if (from) {
    const answer = await api("GET", `/games/${from}`).catch(() => null);
    if (answer?.status === 200) {
      source = { game: answer.body.game, levels: answer.body.levels as unknown[], title: String(answer.body.title) };
      basis.textContent = `${t("changing")} ${source.title}${answer.body.author ? ` (${t("by")} ${String(answer.body.author)})` : ""}`;
      // The work's own address, as the site gives it now (under its maker's handle, or /p/).
      const path = typeof answer.body.path === "string" && answer.body.path.startsWith("/") ? answer.body.path : `/p/${from}`;
      sourceAt = `${location.origin}${path}`;
      // A role-playing game is made again by the maker of those (its tables and the procedure that reads them say it is one).
      const made = source.game as { data?: { people?: unknown }; procedures?: { talk?: unknown } } | null;
      if (made?.data?.people && made.procedures?.talk) connectorAt.textContent = `${location.origin}/mcp/rpg`;
      // A story is asked about as a story.
      const told = (source.game as { data?: { story?: unknown } } | null)?.data?.story;
      if (typeof told === "object" && told !== null) idea.placeholder = t("changeHintStory");
      viaConnector.hidden = false;
      without.hidden = false;
    }
  }
  showRequest();
  const who = await account();
  signedIn = who.user;
  if (who.line) accountAt.append(who.line);
  // What somebody signed in has earned, and what of it there is to ask for, where the site keeps points.
  if (who.user) void pointsOf().then((block) => block && accountAt.append(block));
  // A site with signing in shares for nobody else: until they are signed in there is nothing to press, and no name
  // to choose (a game can still be checked and played here).
  if (who.needed) {
    // (The style sheet gives both a display of their own, which the hidden attribute would lose to.)
    share.style.display = "none";
    name.style.display = "none";
  }
  void listMine();
}
void start();
