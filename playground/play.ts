// A game somebody shared, played from its address (/p/<id>): the game, who says they made it, that it is a user's
// and not ours, and three things to do about it — make one from it, report it, make your own.
import { markLanguage } from "./language.ts";
import { api, el, playBundle, problemsOf, t } from "./share.ts";

markLanguage();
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

/** Whether the site keeps likes, comments and reports by somebody signed in (learnt when the comments are read). */
let community = false;
const REASONS = ["inappropriate", "spam", "harassment", "copyright", "other"] as const;

/** A report by somebody signed in, of the game or of a comment on it: a reason chosen, and a few words if they like. */
function reportSignedIn(targetType: "game" | "comment", targetId: string): void {
  const dialog = el("dialog", "sh-dialog");
  dialog.id = "report-dialog";
  const reason = el("select");
  reason.id = "report-reason";
  for (const one of REASONS) {
    const option = el("option", "", t(one));
    option.value = one;
    reason.append(option);
  }
  const detail = el("textarea");
  detail.id = "report-detail";
  detail.rows = 3;
  detail.maxLength = 300;
  detail.placeholder = t("reportMore");
  const send = el("button", "sh-button sh-main", t("send"));
  send.id = "send-report";
  const cancel = el("button", "sh-button", t("cancel"));
  const row = el("div", "sh-row");
  row.append(send, cancel);
  const problem = el("p", "sh-error");
  dialog.append(el("p", "", t("reportWhat")), reason, detail, problem, row);
  cancel.onclick = () => dialog.close();
  send.onclick = async () => {
    send.disabled = true;
    const answer = await api("POST", "/reports", {
      targetType,
      targetId,
      reason: reason.value,
      ...(detail.value.trim() ? { detail: detail.value } : {}),
    }).catch(() => null);
    if (answer?.status === 200 || answer?.status === 201) {
      dialog.replaceChildren(el("p", "", t("reported")));
      setTimeout(() => dialog.close(), 1600);
    } else if (answer?.status === 401) {
      const go = el("a", "sh-button sh-main", t("signInToReport"));
      go.id = "report-sign-in";
      go.href = `/api/auth/x/start?next=${encodeURIComponent(location.pathname + location.search)}`;
      dialog.replaceChildren(go, cancel);
    } else {
      send.disabled = false;
      problem.textContent = String(answer?.body.error ?? "");
    }
  };
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}

function report(): void {
  if (community) return reportSignedIn("game", id);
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

type Comment = { id: string; handle: string | null; displayName: string; body: string; createdAt: string; canDelete: boolean };
type Talk = { likeCount: number; likedByMe: boolean; commentCount: number; comments: Comment[] };

/**
 * Likes and comments, where the site keeps them: a heart with its count and a button that opens what was said.
 * Every word of somebody else's is set as text, and no picture of theirs is fetched.
 */
async function talk(): Promise<void> {
  const first = await api("GET", `/games/${id}/comments`).catch(() => null);
  // A site that keeps none (no database) answers otherwise: the page is as it was.
  if (first?.status !== 200 || !Array.isArray(first.body.comments)) return;
  let state = first.body as Talk;
  // Reports by somebody signed in, where there is a way to sign in; a site without one reports as it always did.
  community = first.body.signIn === true;
  const signIn = (): HTMLAnchorElement => {
    const go = el("a", "sh-button sh-main", t("signInToTalk"));
    go.id = "talk-sign-in";
    go.href = `/api/auth/x/start?next=${encodeURIComponent(location.pathname + location.search)}`;
    return go;
  };
  const like = el("button", "sh-button sh-quiet sh-like");
  like.id = "like";
  const open = el("button", "sh-button sh-quiet");
  open.id = "comments";
  const show = () => {
    like.textContent = `${state.likedByMe ? "♥" : "♡"} ${state.likeCount}`;
    like.setAttribute("aria-label", t("like"));
    like.setAttribute("aria-pressed", String(state.likedByMe));
    like.classList.toggle("sh-liked", state.likedByMe);
    open.textContent = `${t("comments")} ${state.commentCount}`;
  };
  const dialog = el("dialog", "sh-dialog sh-talk");
  dialog.id = "talk";
  const list = el("ul", "sh-comments");
  const words = el("textarea");
  words.id = "comment";
  words.rows = 3;
  words.maxLength = 500;
  words.placeholder = t("say");
  const post = el("button", "sh-button sh-main", t("post"));
  post.id = "post-comment";
  const close = el("button", "sh-button", t("close"));
  close.onclick = () => dialog.close();
  const problem = el("p", "sh-error");
  problem.id = "talk-error";
  const row = el("div", "sh-row");
  row.append(post, close);
  const form = el("div", "sh-talk-form");
  form.append(words, problem, row);
  dialog.append(el("h2", "", t("comments")), list, form);
  // Asked to sign in (by the site, when something was tried): the way in takes the form's place.
  const askIn = () => form.replaceChildren(signIn(), close);
  const fill = () => {
    show();
    list.replaceChildren();
    if (state.comments.length === 0) list.append(el("li", "sh-hint", t("noComments")));
    for (const comment of state.comments) {
      const item = el("li", "sh-comment");
      const who = el(comment.handle ? "a" : "span", "sh-comment-who", comment.handle ? `@${comment.handle}` : comment.displayName);
      if (who instanceof HTMLAnchorElement) {
        who.href = `https://x.com/${comment.handle}`;
        who.target = "_blank";
        who.rel = "noopener";
      }
      const head = el("div", "sh-comment-head");
      head.append(who, el("span", "sh-comment-when", comment.createdAt.slice(0, 10)));
      if (comment.canDelete) {
        const remove = el("button", "sh-button sh-quiet sh-small", t("remove"));
        remove.onclick = async () => {
          remove.disabled = true;
          const answer = await api("DELETE", `/games/${id}/comments/${comment.id}`).catch(() => null);
          if (answer?.status === 200) state = { ...state, comments: answer.body.comments as Comment[], commentCount: Number(answer.body.commentCount) };
          fill();
        };
        head.append(remove);
      } else {
        // Somebody else's: theirs to report. (The dialog of comments makes way for the one that asks why.)
        const flag = el("button", "sh-button sh-quiet sh-small", t("report"));
        flag.onclick = () => {
          dialog.close();
          reportSignedIn("comment", comment.id);
        };
        head.append(flag);
      }
      item.append(head, el("p", "sh-comment-body", comment.body));
      list.append(item);
    }
  };
  like.onclick = async () => {
    like.disabled = true;
    const answer = await api("POST", `/games/${id}/like`, { liked: !state.likedByMe }).catch(() => null);
    like.disabled = false;
    if (answer?.status === 200) state = { ...state, likeCount: Number(answer.body.likeCount), likedByMe: answer.body.likedByMe === true };
    else if (answer?.status === 401) {
      askIn();
      dialog.showModal();
    }
    show();
  };
  post.onclick = async () => {
    if (!words.value.trim()) return words.focus();
    post.disabled = true;
    problem.textContent = "";
    const answer = await api("POST", `/games/${id}/comments`, { body: words.value }).catch(() => null);
    post.disabled = false;
    if (answer?.status === 201) {
      state = { ...state, comments: answer.body.comments as Comment[], commentCount: Number(answer.body.commentCount) };
      words.value = "";
      fill();
    } else if (answer?.status === 401) askIn();
    else problem.textContent = String(answer?.body.error ?? "");
  };
  open.onclick = () => {
    fill();
    dialog.showModal();
  };
  document.body.append(dialog);
  show();
  bar.append(like, open);
  // When a play ends, the heart asks to be looked at, once: a quiet word for the maker is a press away.
  const watch = new MutationObserver(() => {
    if (!/"outcome":\{/.test(stage.querySelector(".gs-player")?.getAttribute("data-state") ?? "")) return;
    like.classList.add("sh-nudge");
    watch.disconnect();
  });
  watch.observe(stage, { subtree: true, attributes: true, attributeFilter: ["data-state"] });
}

async function start(): Promise<void> {
  // Whose page this is, first on the bar, and the way to the rest of the site — there whether or not the game is.
  const home = el("a", "sh-made", "MulmoGames");
  home.id = "home";
  home.href = "/";
  bar.append(home);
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
  void talk();
}
void start();
