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
