// The keeper's page: what has been reported, and a button that takes a game down. The token is asked for each time
// the page is opened and kept nowhere.
import { api, el } from "./share.ts";

const page = document.getElementById("page")!;
const token = el("input");
token.type = "password";
token.id = "token";
token.placeholder = "Keeper's token";
token.autocomplete = "off";
const load = el("button", "sh-button sh-main", "Show reports");
load.id = "load";
const row = el("div", "sh-row");
row.append(load);
const list = el("ul", "sh-list");
list.id = "reports";
page.append(el("h1", "", "Reports"), token, row, list);

async function show(): Promise<void> {
  const answer = await api("GET", "/reports", undefined, token.value);
  if (answer.status !== 200) return list.replaceChildren(el("li", "", String(answer.body.error ?? answer.status)));
  const reports = answer.body.reports as { key: string; id: string; reason: string; at: string; title: string | null; author: string | null }[];
  if (reports.length === 0) return list.replaceChildren(el("li", "", "Nothing has been reported."));
  list.replaceChildren(
    ...reports.map((report) => {
      const item = el("li");
      const about = el("div");
      const link = el("a", "", report.title ?? "(taken down)");
      link.href = `/p/${report.id}`;
      link.target = "_blank";
      link.rel = "noopener";
      about.append(link, ` ${report.author ? `by ${report.author} ` : ""}· ${report.at.slice(0, 16).replace("T", " ")}`, el("div", "sh-hint", report.reason));
      const down = el("button", "sh-button", "Take the game down");
      down.onclick = async () => {
        if (!window.confirm(`Take down "${report.title}"?`)) return;
        await api("DELETE", `/games/${report.id}`, undefined, token.value);
        void show();
      };
      const dismiss = el("button", "sh-button sh-quiet", "Dismiss");
      dismiss.onclick = async () => {
        await api("DELETE", `/reports/${report.key}`, undefined, token.value);
        void show();
      };
      item.append(about, down, dismiss);
      return item;
    }),
  );
}
load.onclick = () => void show();

// The shelf of the front page: what is on it, and what the keeper keeps off it.
const shelfList = el("ul", "sh-list");
shelfList.id = "shelf";
const loadShelf = el("button", "sh-button sh-main", "Show the shelf");
loadShelf.id = "load-shelf";
const shelfRow = el("div", "sh-row");
shelfRow.append(loadShelf);
page.append(el("h1", "", "Shelf"), shelfRow, shelfList);
async function showShelf(): Promise<void> {
  const answer = await api("GET", "/community/games?all", undefined, token.value);
  if (answer.status !== 200) return shelfList.replaceChildren(el("li", "", String(answer.body.error ?? answer.status)));
  const shelved = answer.body.games as { id: string; title: string; author?: string; path: string; points: number; hidden?: boolean }[];
  if (shelved.length === 0) return shelfList.replaceChildren(el("li", "", "Nothing is on the shelf."));
  shelfList.replaceChildren(
    ...shelved.map((one) => {
      const item = el("li");
      const link = el("a", "", one.title);
      link.href = one.path;
      link.target = "_blank";
      link.rel = "noopener";
      const about = el("div");
      about.append(link, ` ${one.author ? `by ${one.author} ` : ""}· ${one.points} points${one.hidden ? " · kept off" : ""}`);
      const turn = el("button", "sh-button", one.hidden ? "Put back" : "Keep off the shelf");
      turn.onclick = async () => {
        await api("POST", `/community/games/${one.id}/hidden`, { hidden: !one.hidden }, token.value);
        void showShelf();
      };
      item.append(about, turn);
      return item;
    }),
  );
}
loadShelf.onclick = () => void showShelf();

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
const queueList = el("ul", "sh-list");
queueList.id = "queue";
const loadQueue = el("button", "sh-button sh-main", "Show what was reported");
loadQueue.id = "load-queue";
const queueRow = el("div", "sh-row");
queueRow.append(loadQueue);
page.append(el("h1", "", "Reported by people signed in"), queueRow, queueList);
async function showQueue(): Promise<void> {
  const answer = await api("GET", "/admin/reports", undefined, token.value);
  if (answer.status !== 200) return queueList.replaceChildren(el("li", "", String(answer.body.error ?? answer.status)));
  const reported = answer.body.reports as Reported[];
  if (reported.length === 0) return queueList.replaceChildren(el("li", "", "Nothing is waiting."));
  const act = (label: string, quiet: boolean, what: () => Promise<unknown>, sure?: string) => {
    const button = el("button", `sh-button${quiet ? " sh-quiet" : ""}`, label);
    button.onclick = async () => {
      if (sure && !window.confirm(sure)) return;
      await what();
      void showQueue();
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
}
loadQueue.onclick = () => void showQueue();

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
const loadAsked = el("button", "sh-button sh-main", "Show what was asked for");
loadAsked.id = "load-redemptions";
const askedList = el("ul", "sh-list");
askedList.id = "asked";
const askedRow = el("div", "sh-row");
askedRow.append(loadAsked);
page.append(el("h1", "", "Points asked to be turned into something"), askedRow, askedList);
async function showAsked(): Promise<void> {
  const answer = await api("GET", "/admin/redemptions", undefined, token.value);
  if (answer.status !== 200) return askedList.replaceChildren(el("li", "", String(answer.body.error ?? answer.status)));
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
          void showAsked();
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
}
loadAsked.onclick = () => void showAsked();
