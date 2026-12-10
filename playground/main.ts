// The playground & Daily Hub: Today's Challenges, Score Challenge, and full-viewport gameplay (no left bar while playing).
import { loadGame, loadLevel, type Game, type Level } from "../src/index.ts";
import { dayCount, dayOf } from "../src/daily.ts";
import { mountGame, type Player } from "../src/player.ts";
import { FRONT_WORDS } from "./front-words.ts";
import { language, languagePicker, markLanguage } from "./language.ts";
import { heldOf } from "./held.ts";
import { gameIcon } from "./icons.ts";
import { boardOf } from "./scores.ts";
import { games } from "virtual:games";

type Entry = { game: Game; doc: unknown; levels: Level[]; assets: Record<string, string> };

const entries: Entry[] = games.map(({ doc, levels, assets }) => {
  const game = loadGame(doc);
  return { game, doc, levels: levels.map((level) => loadLevel(game, level)), assets };
});
const byId = new Map(entries.map((entry) => [entry.game.id, entry]));

const DAILY_ORDER = ["letter-loom", "pebble-pop", "lantern-keeper", "mosaic-drop"] as const;
const DAILY_PUZZLE_IDS = new Set(["lantern-keeper", "mosaic-drop"]);

markLanguage();
const frontWords = FRONT_WORDS[language()];
// The words the page's markup holds are written in the reader's language once, before anything is drawn.
document.querySelectorAll<HTMLElement>("[data-word]").forEach((node) => {
  const word = node.dataset.word;
  const said = word === undefined ? undefined : Object.entries(frontWords).find(([key]) => key === word)?.[1];
  if (typeof said === "string") node.textContent = said;
});
const nav = document.getElementById("games")!;
document.getElementById("hub")!.append(languagePicker());
const stage = document.getElementById("stage")!;
const script = document.getElementById("script")!;
const hubAccount = document.getElementById("hub-account")!;
const dailyHub = document.getElementById("daily-hub")!;
const dailyMeta = document.getElementById("daily-meta")!;
const dailyCards = document.getElementById("daily-cards")!;
const scoreHub = document.getElementById("score-hub")!;
const scoreCards = document.getElementById("score-cards")!;
const allGamesSection = document.getElementById("all-games-section")!;

let player: Player | undefined;

type DailyStatus = {
  date: string;
  signedIn: boolean;
  signIn: boolean;
  handle?: string;
  completed: Record<string, boolean>;
  milestones: Record<string, boolean>;
  streak: number;
  playerPoints: number;
};

const LOCAL_DAILY_KEY = "mulmogames.daily.local";
type LocalDaily = { byDate: Record<string, string[]> };
function readLocalDaily(): LocalDaily {
  try {
    const raw = window.localStorage.getItem(LOCAL_DAILY_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<LocalDaily>) : null;
    return { byDate: parsed && typeof parsed.byDate === "object" && parsed.byDate ? parsed.byDate : {} };
  } catch {
    return { byDate: {} };
  }
}
function markLocalDaily(date: string, gameId: string): void {
  const data = readLocalDaily();
  const list = new Set(data.byDate[date] ?? []);
  list.add(gameId);
  data.byDate[date] = [...list];
  try {
    window.localStorage.setItem(LOCAL_DAILY_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage errors.
  }
}
function localStreak(today: string): number {
  const data = readLocalDaily();
  const days = new Set<number>();
  for (const [date, ids] of Object.entries(data.byDate)) {
    if (ids.length === 0) continue;
    const n = dayCount(date);
    if (n !== null) days.add(n);
  }
  const nowDay = dayCount(today);
  if (nowDay === null) return 0;
  let cursor = days.has(nowDay) ? nowDay : days.has(nowDay - 1) ? nowDay - 1 : null;
  if (cursor === null) return 0;
  let streak = 0;
  while (days.has(cursor)) {
    streak++;
    cursor--;
  }
  return streak;
}

let status: DailyStatus = {
  date: dayOf(Date.now()),
  signedIn: false,
  signIn: false,
  completed: Object.fromEntries(DAILY_ORDER.map((id) => [id, false])),
  milestones: { "grove-doubles": false },
  streak: 0,
  playerPoints: 0,
};

function mergeLocalIntoStatus(): void {
  // Signed-in accounts use server-verified progress only; local progress is for guests.
  if (status.signedIn) return;
  const today = status.date;
  const local = readLocalDaily().byDate[today] ?? [];
  for (const id of local) {
    if (id in status.completed) status.completed[id] = true;
  }
  status.streak = localStreak(today);
}
mergeLocalIntoStatus();

async function refreshStatus(): Promise<void> {
  const response = await fetch("/api/daily/status").catch(() => null);
  if (response?.ok && (response.headers.get("content-type") ?? "").includes("json")) {
    const data = (await response.json().catch(() => null)) as Partial<DailyStatus> | null;
    if (data && typeof data.date === "string" && data.completed) {
      status = {
        date: data.date,
        signedIn: Boolean(data.signedIn),
        signIn: Boolean(data.signIn),
        ...(data.handle ? { handle: data.handle } : {}),
        completed: { ...Object.fromEntries(DAILY_ORDER.map((id) => [id, false])), ...data.completed },
        milestones: { "grove-doubles": false, ...(data.milestones ?? {}) },
        streak: typeof data.streak === "number" ? data.streak : 0,
        playerPoints: typeof data.playerPoints === "number" ? data.playerPoints : 0,
      };
    }
  }
  mergeLocalIntoStatus();
  renderHub();
}

function renderHub(): void {
  // Header account / streak badge
  hubAccount.replaceChildren();
  if (status.signedIn) {
    // Who is signed in is the way to their own page: every work of theirs, and what is new of them.
    const pill = document.createElement(status.handle ? "a" : "span");
    pill.className = "hub-pill";
    if (pill instanceof HTMLAnchorElement) {
      pill.id = "hub-mine";
      pill.href = `/games/${status.handle}`;
    }
    const parts = [
      status.handle ? `@${status.handle}` : frontWords.signedIn,
      frontWords.points(status.playerPoints),
      ...(status.streak > 0 ? [frontWords.streakShort(status.streak)] : []),
    ];
    pill.textContent = parts.join(" · ");
    hubAccount.append(pill);
  } else if (status.signIn) {
    const link = document.createElement("a");
    link.className = "hub-signin";
    link.href = `/api/auth/x/start?next=${encodeURIComponent(location.pathname + location.search)}`;
    link.textContent = frontWords.signIn;
    hubAccount.append(link);
  }

  // What people made: the lists of sound novels and RPGs, first on the page — on a site where people sign in and
  // share. The site that shows what is finished is one (known as the page is built, so nothing moves when the
  // service answers); any other says so when asked.
  document.getElementById("made-hub")!.hidden = !(import.meta.env.MODE === "featured" || status.signIn || status.signedIn);

  // Today's Challenges (4 daily games)
  const dailyEntries = DAILY_ORDER.map((id) => byId.get(id)).filter((e): e is Entry => Boolean(e));
  dailyHub.hidden = dailyEntries.length === 0;
  if (dailyEntries.length > 0) {
    const doneCount = dailyEntries.filter((e) => status.completed[e.game.id]).length;
    dailyMeta.replaceChildren();
    const prog = document.createElement("span");
    prog.className = `hub-badge${doneCount === dailyEntries.length ? " is-done" : ""}`;
    prog.textContent = frontWords.todayDone(doneCount, dailyEntries.length);
    dailyMeta.append(prog);
    if (status.streak > 0) {
      const streak = document.createElement("span");
      streak.className = "hub-badge hub-streak";
      streak.textContent = frontWords.streak(status.streak);
      dailyMeta.append(streak);
    }

    dailyCards.replaceChildren();
    for (const entry of dailyEntries) {
      const done = Boolean(status.completed[entry.game.id]);
      const card = document.createElement("div");
      card.className = `hub-card${done ? " is-cleared" : ""}`;
      card.dataset.game = entry.game.id;

      const main = document.createElement("button");
      main.type = "button";
      main.className = "hub-card-main";
      main.append(gameIcon(entry.game.id, "game-icon hub-icon"));

      const body = document.createElement("div");
      body.className = "hub-card-body";
      const title = document.createElement("strong");
      title.textContent = entry.game.title;
      const sub = document.createElement("span");
      sub.className = "hub-card-sub";
      sub.textContent = frontWords.dailySubtitles[entry.game.id] ?? entry.game.description ?? "";
      const state = document.createElement("span");
      state.className = `hub-card-state${done ? " is-done" : ""}`;
      state.textContent = done ? frontWords.cleared : frontWords.playToday;
      body.append(title, sub, state);
      main.append(body);
      main.onclick = () => open(entry, { daily: true });

      const foot = document.createElement("div");
      foot.className = "hub-card-foot";
      const practice = document.createElement("button");
      practice.type = "button";
      practice.className = "hub-practice-link";
      practice.textContent = frontWords.practice(entry.levels.length);
      practice.onclick = () => open(entry, { daily: false });
      foot.append(practice);

      card.append(main, foot);
      dailyCards.append(card);
    }
  }

  // Score Challenge (Grove Doubles / 2048)
  const doubles = byId.get("grove-doubles");
  scoreHub.hidden = !doubles;
  if (doubles) {
    const reached = Boolean(status.milestones["grove-doubles"]);
    scoreCards.replaceChildren();
    const card = document.createElement("div");
    card.className = `hub-card${reached ? " is-cleared" : ""}`;
    card.dataset.game = doubles.game.id;
    const main = document.createElement("button");
    main.type = "button";
    main.className = "hub-card-main";
    main.append(gameIcon(doubles.game.id, "game-icon hub-icon"));
    const body = document.createElement("div");
    body.className = "hub-card-body";
    const title = document.createElement("strong");
    title.textContent = doubles.game.title;
    const sub = document.createElement("span");
    sub.className = "hub-card-sub";
    sub.textContent = frontWords.doublesGoal;
    const state = document.createElement("span");
    state.className = `hub-card-state${reached ? " is-done" : ""}`;
    state.textContent = reached ? frontWords.doublesReached : frontWords.play;
    body.append(title, sub, state);
    main.append(body);
    main.onclick = () => open(doubles, { daily: false });
    card.append(main);
    scoreCards.append(card);
  }

  // On featured builds (only the 5 hub games), hide the redundant "All Games" list so the Hub stays spotless.
  const featuredOnly = entries.length <= 5 && dailyEntries.length > 0;
  allGamesSection.hidden = featuredOnly;
}

function close(): void {
  player?.dispose();
  player = undefined;
  document.body.classList.remove("playing");
  [...nav.children].forEach((button) => button.classList.remove("active"));
  const params = new URLSearchParams(location.search);
  params.delete("daily");
  const search = params.toString();
  history.replaceState(null, "", `${location.pathname}${search ? `?${search}` : ""}`);
  void refreshStatus();
}

const query = new URLSearchParams(location.search);
const whole = (name: string) => (/^-?\d+$/.test(query.get(name) ?? "") ? Number(query.get(name)) : undefined);
const seedAsked = whole("seed");
const levelAsked = whole("level");
const dailyAsked = query.has("daily");
let askedUsed = false;

function nextDailyFor(currentId: string): { label: string; go: () => void } | null {
  const candidates = DAILY_ORDER.filter((id) => id !== currentId && byId.has(id) && !status.completed[id]);
  const nextId = candidates[0];
  if (nextId) {
    const nextEntry = byId.get(nextId)!;
    return { label: frontWords.nextDaily(nextEntry.game.title), go: () => open(nextEntry, { daily: true }) };
  }
  return {
    label: status.completed[currentId] ? frontWords.allDailiesDone : frontWords.backToChallenges,
    go: close,
  };
}

function open(entry: Entry, opts?: { daily?: boolean }): void {
  player?.dispose();
  const first = !askedUsed;
  askedUsed = true;
  const startAt = first && levelAsked !== undefined && levelAsked >= 1 && levelAsked <= entry.levels.length ? levelAsked - 1 : 0;
  const startDaily = opts?.daily ?? (first && dailyAsked);
  const address = (play: { daily: boolean; level: number; seed?: number }) => {
    const search = play.daily ? "?daily" : play.seed === undefined ? "" : `?seed=${play.seed}${play.level > 0 ? `&level=${play.level + 1}` : ""}`;
    return `${location.origin}${location.pathname}${search}#${entry.game.id}`;
  };
  const isDailyPuzzle = DAILY_PUZZLE_IDS.has(entry.game.id);
  const onDailyClear = isDailyPuzzle
    ? async (play: { daily: string; log: unknown }) => {
        const res = await fetch(`/api/daily/${encodeURIComponent(entry.game.id)}/clear`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(play),
        }).catch(() => null);
        if (!res || !(res.headers.get("content-type") ?? "").includes("json")) return null;
        if (res.status === 401) {
          return status.signIn ? { signIn: `/api/auth/x/start?next=${encodeURIComponent(`${location.pathname}?daily#${entry.game.id}`)}` } : null;
        }
        if (!res.ok) return null;
        const data = (await res.json()) as { points?: { earned: number; total: number } };
        if (data.points) {
          status.completed[entry.game.id] = true;
          status.playerPoints = data.points.total;
          return data.points;
        }
        return null;
      }
    : undefined;

  const rawBoard = boardOf(entry.game.id);
  let dailyTarget: number | undefined;
  const board = rawBoard
    ? {
        ...rawBoard,
        async list(queryBoard: Parameters<typeof rawBoard.list>[0]) {
          const listed = await rawBoard.list(queryBoard);
          if (queryBoard.daily && typeof listed?.target === "number") dailyTarget = listed.target;
          return listed;
        },
        async post(run: Parameters<typeof rawBoard.post>[0]) {
          const res = await rawBoard.post(run);
          if (!("error" in res) && res.points) {
            status.playerPoints = res.points.total;
            if (run.daily && (res.points.earned > 0 || status.completed[entry.game.id])) {
              status.completed[entry.game.id] = true;
            }
            if (entry.game.id === "grove-doubles" && res.points.earned > 0) status.milestones["grove-doubles"] = true;
          }
          return res;
        },
      }
    : undefined;

  const params = new URLSearchParams(location.search);
  if (opts?.daily === true) params.set("daily", "");
  else if (opts?.daily === false) params.delete("daily");
  const nextSearch = params.toString().replace(/=(?=&|$)/g, "");
  history.replaceState(null, "", `${location.pathname}${nextSearch ? `?${nextSearch}` : ""}#${entry.game.id}`);

  player = mountGame(stage, entry.game, entry.levels, startAt, (src) => entry.assets[src], {
    language: language(),
    onExit: close,
    icon: gameIcon(entry.game.id, "game-icon gs-header-icon"),
    address,
    ...(board ? { board } : {}),
    ...(entry.game.daily?.secret ? { held: heldOf(entry.game.id, frontWords) } : {}),
    ...(onDailyClear ? { onDailyClear } : {}),
    onCleared: ({ daily, won, score }) => {
      if (!daily) return;
      if (won) {
        if (!status.signedIn) {
          markLocalDaily(daily, entry.game.id);
          status.streak = localStreak(status.date);
        }
        status.completed[entry.game.id] = true;
      } else if (!status.signedIn && entry.game.id === "pebble-pop" && dailyTarget !== undefined && score !== undefined && score > dailyTarget) {
        markLocalDaily(daily, entry.game.id);
        status.completed[entry.game.id] = true;
        status.streak = localStreak(status.date);
      }
    },
    nextDaily: () => nextDailyFor(entry.game.id),
    ...(startDaily ? { daily: true } : {}),
    ...(first && seedAsked !== undefined ? { seed: seedAsked } : {}),
  });
  document.body.classList.add("playing");
  script.textContent = JSON.stringify(entry.doc, null, 2);
  [...nav.children].forEach((button, i) => button.classList.toggle("active", entries[i] === entry));
}

for (const entry of entries) {
  const button = document.createElement("button");
  button.append(gameIcon(entry.game.id, "game-icon nav-icon"));
  const text = document.createElement("div");
  text.className = "nav-text";
  const name = document.createElement("strong");
  name.textContent = entry.game.title;
  const about = document.createElement("span");
  about.textContent = `${entry.game.description ?? ""}${entry.levels.length > 1 ? ` · ${frontWords.levels(entry.levels.length)}` : ""}`;
  text.append(name, about);
  button.append(text);
  button.onclick = () => open(entry);
  nav.append(button);
}

renderHub();
void refreshStatus();

const asked = entries.find((e) => e.game.id === location.hash.slice(1));
if (asked) open(asked);

// The shelf: games people made that are on the site's lists (share/lists.ts). Sound novels and RPGs have pages of
// their own (/novels, /rpgs); what is neither is listed here.
type Shelved = { title: string; author?: string; path: string; likeCount: number };
void (async () => {
  const response = await fetch("/api/community/games?kind=game").catch(() => null);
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
    about.textContent = `${one.author ? `${frontWords.by(one.author)} · ` : ""}♥ ${one.likeCount}`;
    link.append(name, about);
    const item = document.createElement("li");
    item.append(link);
    list.append(item);
  }
  shelf.hidden = false;
})();
