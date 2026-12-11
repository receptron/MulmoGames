// The keeper's pages (PLAY_MAKE_SHARE_PLAN.md, Phase 3): the works to choose for the site's lists and what listing
// by points is set to, how far people went, what was reported, what was asked for. Where people sign in, a keeper
// is somebody signed in whose account the server was told of, and everything is shown at once; on a site with no
// signing in the keeper's token is asked for each time the page is opened, and kept nowhere.
import { accountEnd, signInAddress, who as whoIsIn } from "./chrome.ts";
import { api, el } from "./share.ts";
import { kindWord, type Work } from "./works.ts";

const page = document.getElementById("page")!;
const top = el("div", "sh-top");
const heading = el("h1");
const home = el("a", "", "MulmoGames");
home.href = "/";
heading.append(home, " · Keeper");
top.append(heading);
const gate = el("div");
gate.id = "gate";
const body = el("div");
body.id = "keeper";
page.append(top, gate, body);

const token = el("input");
token.type = "password";
token.id = "token";
token.placeholder = "Keeper's token";
token.autocomplete = "off";
/** The parts of the page, each with what shows it: pressed by hand with a token, all at once for a keeper signed in. */
const shows: (() => Promise<void>)[] = [];
function part(title: string, id: string, loadId: string, label: string, show: (list: HTMLUListElement) => Promise<void>, before: HTMLElement[] = []): void {
  const list = el("ul", "sh-list");
  list.id = id;
  const load = el("button", "sh-button sh-main sh-small", label);
  load.id = loadId;
  const row = el("div", "sh-row");
  row.append(load);
  const again = (): Promise<void> => show(list);
  load.onclick = () => void again();
  shows.push(again);
  body.append(el("h2", "", title), row, ...before, list);
}
const failed = (list: HTMLElement, answer: { status: number; body: Record<string, unknown> }): void =>
  list.replaceChildren(el("li", "", String(answer.body.error ?? answer.status)));
const linkTo = (words: string, href: string): HTMLAnchorElement => {
  const link = el("a", "", words);
  link.href = href;
  link.target = "_blank";
  link.rel = "noopener";
  return link;
};

// The works to choose from: every work its maker shows. One picked is on the site's lists (/novels, /rpgs, the front
// page's shelf); listing by points, when it is on, lets in the others that have enough.
type Choice = Work & {
  points: number;
  picked: boolean;
  repick?: boolean;
  hidden: boolean;
  reported: number;
  muchReported: boolean;
  blocked: boolean;
  listed: boolean;
};
type Settings = { listByPoints: "off" | "auto" | "approve"; minPoints: number };
const BY_POINTS: [Settings["listByPoints"], string][] = [
  ["off", "Off: only works a keeper picked are listed"],
  ["auto", "On: a work with enough points is listed by itself"],
  ["approve", "Ask: a work with enough points waits here for a keeper to pick it"],
];
const settingsBox = el("div", "kp-settings");
settingsBox.id = "settings";
const byPoints = el("select");
byPoints.id = "by-points";
for (const [value, words] of BY_POINTS) {
  const option = el("option", "", words);
  option.value = value;
  byPoints.append(option);
}
const least = el("input");
least.id = "min-points";
least.type = "number";
least.min = "1";
least.step = "1";
const would = el("p", "sh-hint");
would.id = "would";
const save = el("button", "sh-button sh-small", "Save");
save.id = "save-settings";
const byLabel = el("label", "", "Listing by points ");
byLabel.append(byPoints);
const leastLabel = el("label", "", "Least points ");
leastLabel.append(least);
settingsBox.append(byLabel, leastLabel, save, would);
settingsBox.hidden = true;
let choices: Choice[] = [];
/** Which works would be on the lists by their points at the number in the box: said before anything is saved. */
function sayWould(): void {
  const at = Number(least.value);
  const reached = choices.filter((one) => !one.picked && !one.repick && !one.hidden && !one.blocked && !one.muchReported && one.points >= at);
  const names = reached.map((one) => `"${one.title}"`).join(", ");
  would.textContent =
    byPoints.value === "off"
      ? `Turned on at ${at} points, ${reached.length === 0 ? "no work would be listed by its points" : `these would be listed by their points: ${names}`}.`
      : reached.length === 0
        ? `No work that is not picked has ${at} points.`
        : byPoints.value === "auto"
          ? `Listed by their points at ${at}: ${names}.`
          : `Reached ${at} points and waiting to be picked: ${names}.`;
}
byPoints.onchange = sayWould;
least.oninput = sayWould;

part(
  "Works to choose",
  "works",
  "load-works",
  "Show the works",
  async (list) => {
    const answer = await api("GET", "/admin/works", undefined, token.value);
    if (answer.status !== 200) return failed(list, answer);
    choices = answer.body.works as Choice[];
    const settings = answer.body.settings as Settings;
    byPoints.value = settings.listByPoints;
    least.value = String(settings.minPoints);
    settingsBox.hidden = false;
    sayWould();
    const again = (): void => void shows[0]!();
    save.onclick = async () => {
      await api("POST", "/admin/settings", { listByPoints: byPoints.value, minPoints: Number(least.value) }, token.value);
      again();
    };
    if (choices.length === 0) return list.replaceChildren(el("li", "", "No maker has put a work on their page yet."));
    list.replaceChildren(
      ...choices.map((one) => {
        const item = el("li");
        item.dataset.id = one.id;
        const about = el("div");
        const waits = settings.listByPoints === "approve" && !one.picked && one.points >= settings.minPoints;
        about.append(
          linkTo(one.title, one.path),
          ` ${one.author ? `by ${one.author} ` : ""}· ${kindWord(one.kind)} · ${one.points} points · ♥ ${one.likeCount}`,
          `${one.picked ? " · picked" : ""}${one.repick ? " · updated since it was picked: look again" : ""}${one.listed ? " · on the lists" : ""}${waits ? " · reached the points" : ""}`,
          `${one.hidden ? " · kept off" : ""}${one.reported > 0 ? ` · ${one.reported} open ${one.reported === 1 ? "report" : "reports"}` : ""}${one.blocked ? " · maker set aside" : ""}`,
        );
        const refusal = el("p", "sh-hint");
        refusal.dataset.says = "refused";
        refusal.hidden = true;
        const pick = el("button", `sh-button sh-small${one.picked ? " sh-quiet" : " sh-main"}`, one.picked ? "Unpick" : "Pick");
        pick.dataset.does = "pick";
        pick.onclick = async () => {
          // (What was looked at is said: a work its maker updated meanwhile is not picked unseen, and the list is read again.)
          const answer = await api("POST", `/admin/works/${one.id}/picked`, { picked: !one.picked, seen: one.updated ?? one.created }, token.value).catch(
            () => null,
          );
          // Refused — updated since the list was read, or a moment ago: said, and left on the page to be read.
          if (answer?.status !== 200) {
            refusal.textContent = String(answer?.body.error ?? "It could not be done: try again.");
            refusal.hidden = false;
            return;
          }
          again();
        };
        const keep = el("button", "sh-button sh-small sh-quiet", one.hidden ? "Put back" : "Keep off the lists");
        keep.dataset.does = "hide";
        keep.onclick = async () => {
          await api("POST", `/community/games/${one.id}/hidden`, { hidden: !one.hidden }, token.value);
          again();
        };
        item.append(about, pick, keep, refusal);
        return item;
      }),
    );
  },
  [settingsBox],
);

// How far people went on the way from playing to making, counted with no person in it.
type Counts = { open: number; end: number; like: number; share: number; make: number };
part("The way people took", "counts", "load-counts", "Show the counts", async (list) => {
  const answer = await api("GET", "/admin/counts", undefined, token.value);
  if (answer.status !== 200) return failed(list, answer);
  const line = (name: string, counts: Counts): HTMLElement =>
    el("li", "", `${name}: opened ${counts.open} · ended ${counts.end} · liked ${counts.like} · shared on ${counts.share} · left to make ${counts.make}`);
  const works = answer.body.works as { id: string; title: string | null; path: string; open: number; end: number; share: number; make: number }[];
  list.replaceChildren(
    line("Last 7 days", answer.body.week as Counts),
    line("Last 30 days", answer.body.month as Counts),
    ...works.map((one) => {
      const item = el("li");
      item.append(linkTo(one.title ?? one.id, one.path), ` · opened ${one.open} · ended ${one.end} · shared on ${one.share} · left to make ${one.make}`);
      return item;
    }),
  );
});

// What somebody signed in reported (share/moderation.ts): gathered by what it is about, the most reported first.
type Reported = {
  targetType: "game" | "comment";
  targetId: string;
  open: number;
  reports: { reason: string; detail: string | null; at: string; by: string | null }[];
  game?: { id: string; title: string; path: string; author?: string } | null;
  comment?: { id: string; gameId: string; body: string; path: string } | null;
  maker: { userId: string; handle: string | null; blocked: boolean } | null;
  hidesFromShelf?: boolean;
};
part("Reported by people signed in", "queue", "load-queue", "Show what was reported", async function showQueue(queueList): Promise<void> {
  const answer = await api("GET", "/admin/reports", undefined, token.value);
  if (answer.status !== 200) return failed(queueList, answer);
  const reported = answer.body.reports as Reported[];
  if (reported.length === 0) return queueList.replaceChildren(el("li", "", "Nothing is waiting."));
  const act = (label: string, quiet: boolean, what: () => Promise<unknown>, sure?: string) => {
    const button = el("button", `sh-button${quiet ? " sh-quiet" : ""}`, label);
    button.onclick = async () => {
      if (sure && !window.confirm(sure)) return;
      await what();
      void showQueue(queueList);
    };
    return button;
  };
  queueList.replaceChildren(
    ...reported.map((one) => {
      const item = el("li");
      const about = el("div");
      const path = one.game?.path ?? one.comment?.path;
      const link = el(path ? "a" : "span", "", one.game?.title ?? (one.comment ? "A comment" : "(gone)"));
      if (link instanceof HTMLAnchorElement && path) {
        link.href = path;
        link.target = "_blank";
        link.rel = "noopener";
      }
      const who = one.maker ? ` by ${one.maker.handle ? `@${one.maker.handle}` : "somebody without a handle"}${one.maker.blocked ? " (set aside)" : ""}` : "";
      about.append(link, `${who} · ${one.open} ${one.open === 1 ? "report" : "reports"}${one.hidesFromShelf ? " · kept off the shelf meanwhile" : ""}`);
      // What somebody wrote is shown as the text it is.
      if (one.comment) about.append(el("div", "sh-comment-body", one.comment.body));
      for (const said of one.reports)
        about.append(
          el("div", "sh-hint", `${said.reason}${said.detail ? `: ${said.detail}` : ""} — ${said.by ? `@${said.by}` : "somebody"}, ${said.at.slice(0, 10)}`),
        );
      item.append(about);
      item.append(act("Dismiss", true, () => api("POST", "/admin/reports/dismiss", { targetType: one.targetType, targetId: one.targetId }, token.value)));
      if (one.game)
        item.append(act("Take the game down", false, () => api("DELETE", `/games/${one.game!.id}`, undefined, token.value), `Take down "${one.game.title}"?`));
      if (one.comment)
        item.append(act("Delete the comment", false, () => api("DELETE", `/games/${one.comment!.gameId}/comments/${one.comment!.id}`, undefined, token.value)));
      if (one.maker) {
        const { userId, blocked } = one.maker;
        item.append(
          act(
            blocked ? "Let them back" : "Set them aside",
            false,
            () => api("POST", "/admin/users/blocked", { userId, blocked: !blocked }, token.value),
            blocked ? undefined : "Set this person aside? They will share, like, say and post nothing.",
          ),
        );
      }
      return item;
    }),
  );
});

// What people asked their points to be turned into (share/redeem.ts): seen to here by hand, the oldest first.
type Waiting = {
  id: string;
  userId: string;
  handle: string | null;
  blocked: boolean;
  points: number;
  label: string;
  status: string;
  note?: string;
  at: string;
};
part("Points asked to be turned into something", "asked", "load-redemptions", "Show what was asked for", async function showAsked(askedList): Promise<void> {
  const answer = await api("GET", "/admin/redemptions", undefined, token.value);
  if (answer.status !== 200) return failed(askedList, answer);
  const waiting = answer.body.redemptions as Waiting[];
  if (waiting.length === 0) return askedList.replaceChildren(el("li", "", "Nothing is waiting."));
  askedList.replaceChildren(
    ...waiting.map((one) => {
      const item = el("li");
      const who = el(one.handle ? "a" : "span", "", one.handle ? `@${one.handle}` : "somebody without a handle");
      if (who instanceof HTMLAnchorElement) {
        who.href = `https://x.com/${one.handle}`;
        who.target = "_blank";
        who.rel = "noopener";
      }
      const about = el("div");
      about.append(who, `${one.blocked ? " (set aside)" : ""} · ${one.label} — ${one.points} points · ${one.status} · ${one.at.slice(0, 10)}`);
      const note = el("input");
      note.placeholder = "A word to them (shown on their page)";
      note.maxLength = 500;
      const decide = (label: string, status: string, quiet: boolean, sure?: string) => {
        const button = el("button", `sh-button${quiet ? " sh-quiet" : ""}`, label);
        button.dataset.status = status;
        button.onclick = async () => {
          if (sure && !window.confirm(sure)) return;
          await api("POST", `/admin/redemptions/${one.id}`, { status, ...(note.value.trim() ? { note: note.value.trim() } : {}) }, token.value);
          void showAsked(askedList);
        };
        return button;
      };
      item.append(about, note);
      if (one.status === "requested") item.append(decide("Approve", "approved", true));
      item.append(
        decide("Done: it was given", "fulfilled", false, `Mark "${one.label}" as given? This cannot be changed afterwards.`),
        decide("Refuse and give the points back", "rejected", true, "Refuse this, and give the points back?"),
      );
      return item;
    }),
  );
});

// What anybody said of a game on a site that keeps no accounts (words kept with the games themselves).
part("Reports", "reports", "load", "Show reports", async function show(list): Promise<void> {
  const answer = await api("GET", "/reports", undefined, token.value);
  if (answer.status !== 200) return failed(list, answer);
  const reports = answer.body.reports as { key: string; id: string; reason: string; at: string; title: string | null; author: string | null }[];
  if (reports.length === 0) return void list.replaceChildren(el("li", "", "Nothing has been reported."));
  list.replaceChildren(
    ...reports.map((report) => {
      const item = el("li");
      const about = el("div");
      about.append(
        linkTo(report.title ?? "(taken down)", `/p/${report.id}`),
        ` ${report.author ? `by ${report.author} ` : ""}· ${report.at.slice(0, 16).replace("T", " ")}`,
        el("div", "sh-hint", report.reason),
      );
      const down = el("button", "sh-button", "Take the game down");
      down.onclick = async () => {
        if (!window.confirm(`Take down "${report.title}"?`)) return;
        await api("DELETE", `/games/${report.id}`, undefined, token.value);
        void show(list);
      };
      const dismiss = el("button", "sh-button sh-quiet", "Dismiss");
      dismiss.onclick = async () => {
        await api("DELETE", `/reports/${report.key}`, undefined, token.value);
        void show(list);
      };
      item.append(about, down, dismiss);
      return item;
    }),
  );
});

/**
 * Who may see the page. Where people sign in: a keeper signed in sees everything at once; anybody else is told how
 * one becomes a keeper (and their own number at X, which is what the server is told). With no signing in: a token.
 */
async function start(): Promise<void> {
  const me = await whoIsIn();
  const right = accountEnd(me);
  if (right) top.append(right);
  if (!me.signIn) {
    gate.append(token);
    return;
  }
  body.style.display = "none";
  if (!me.user) {
    const go = el("a", "sh-button sh-main", "Sign in with X");
    go.id = "keeper-sign-in";
    go.href = signInAddress();
    gate.append(el("p", "sh-lead", "These pages are for the site's keepers."), go);
    return;
  }
  const answer = await api("GET", "/auth/keeper").catch(() => null);
  if (answer?.status === 200 && answer.body.keeper === true) {
    body.style.display = "";
    for (const row of body.querySelectorAll<HTMLElement>(".sh-row")) row.style.display = "none";
    for (const show of shows) void show();
    return;
  }
  const not = el("p", "sh-lead", `${me.user.handle ? `@${me.user.handle}` : "This account"} is not a keeper of this site.`);
  not.id = "not-keeper";
  gate.append(not);
  // What the server is told to make this account a keeper: said to its holder alone.
  if (answer?.status === 200 && typeof answer.body.xId === "string") {
    const number = el(
      "p",
      "sh-hint",
      `This account's number at X is ${answer.body.xId}: a keeper is an account whose number is in ADMIN_X_IDS, set on the server.`,
    );
    number.id = "x-id";
    gate.append(number);
  }
}
void start();
