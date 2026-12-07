// A game somebody shared, played from its address (/p/<id>): the game, who says they made it, that it is a user's
// and not ours, and three things to do about it — make one from it, report it, make your own.
import { api, el, playBundle, problemsOf, t } from "./share.ts";

const bar = document.getElementById("bar")!;
const stage = document.getElementById("stage")!;
const id = /\/(?:p|games\/[^/]+)\/([A-Za-z0-9]+)/.exec(location.pathname)?.[1] ?? new URLSearchParams(location.search).get("id") ?? "";

const message = (words: string, list: string[] = []): void => {
  const box = el("div", "sh-message");
  box.id = "message";
  box.append(el("p", "", words));
  if (list.length > 0) {
    const items = el("ul");
    for (const item of list) items.append(el("li", "", item));
    box.append(items);
  }
  const own = el("a", "sh-button sh-main", t("makeOwn"));
  own.href = "/make";
  box.append(own);
  stage.replaceChildren(box);
};

function report(): void {
  const dialog = el("dialog", "sh-dialog");
  const reason = el("textarea");
  reason.rows = 4;
  reason.maxLength = 500;
  reason.id = "reason";
  const send = el("button", "sh-button sh-main", t("send"));
  send.id = "send-report";
  const cancel = el("button", "sh-button", t("cancel"));
  const row = el("div", "sh-row");
  row.append(send, cancel);
  dialog.append(el("p", "", t("reportAsk")), reason, row);
  cancel.onclick = () => dialog.close();
  send.onclick = async () => {
    if (!reason.value.trim()) return;
    send.disabled = true;
    await api("POST", `/games/${id}/report`, { reason: reason.value });
    dialog.replaceChildren(el("p", "", t("reported")));
    setTimeout(() => dialog.close(), 1600);
  };
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}

async function start(): Promise<void> {
  const answer = id ? await api("GET", `/games/${id}`).catch(() => null) : null;
  if (answer?.status !== 200) return message(t("gone"));
  const { game, levels, title, author, from, assets } = answer.body as {
    game: unknown;
    levels: unknown[];
    title: string;
    author?: string;
    from?: { id: string; title: string; author?: string };
    assets?: Record<string, string>;
  };
  document.title = `${title} — MulmoGames`;

  // Everything here is written as text: a name or a title somebody chose is never read as a page.
  const who = el("span", "sh-who");
  who.id = "who";
  who.textContent = author ? `${t("by")} ${author}` : "";
  if (author) who.title = t("said");
  const notice = el("span", "sh-notice", t("userMade"));
  notice.id = "notice";
  bar.append(who);
  if (from) {
    const parent = el("a", "", `${t("from")} ${from.title}${from.author ? ` (${from.author})` : ""}`);
    parent.href = `/p/${from.id}`;
    parent.id = "from";
    bar.append(parent);
  }
  const remix = el("a", "sh-button sh-quiet", t("remix"));
  remix.href = `/make?from=${id}`;
  remix.id = "remix";
  const flag = el("button", "sh-button sh-quiet", t("report"));
  flag.id = "report";
  flag.onclick = report;
  bar.append(notice, remix, flag);

  const problems = problemsOf({ game, levels });
  if (problems.length > 0) return message(t("broken"), problems);
  playBundle(stage, { game, levels, ...(assets ? { assets } : {}) });
}
void start();
