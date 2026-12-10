// A work somebody shared, played from its address: the work, who made it, who is signed in — and, when it has been
// read to its end or played, the three things the site hopes for next: a like, a word about it on X, and a work of
// one's own (PLAY_MAKE_SHARE_PLAN.md, section 3).
import { kindOf, type Kind } from "../share/kind.ts";
import { accountEnd, brand, menu, menuLink, signInAddress, who as whoIsIn, type Who } from "./chrome.ts";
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
  own.id = "message-make";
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
type Talk = { played: boolean; likeCount: number; likedByMe: boolean; commentCount: number; comments: Comment[]; mine?: boolean; shown?: boolean };

/**
 * Having played (3.2). A novel is played when it was read to an end. Any other game when it ended, or when it was
 * played a while — an RPG is long and its hero cannot lose — counted in the inputs the play took, never in time (a
 * game with a clock takes one every tick once begun, so it is asked for many more).
 */
const PLAYED_AFTER = 30;
const BY_ITSELF = 40;
const playedKey = `mulmogames.played.${id}`;
/** What this page itself saw of the play: it stands whether or not the browser keeps anything. */
let playedNow = 0;
/** 0: not played; 1: played a while; 2: to an end. Kept by the browser, so that it is known after signing in. */
const playedHere = (): number => {
  try {
    return Math.max(playedNow, Number(localStorage.getItem(playedKey)) || 0);
  } catch {
    return playedNow;
  }
};

/** What somebody signed out meant to do, kept while they are away signing in (3.4): good for ten minutes, used once. */
const MEANT_KEY = "mulmogames.meant";
const MEANT_FOR = 600_000;
const keepMeant = (): void => {
  try {
    localStorage.setItem(MEANT_KEY, JSON.stringify({ id, like: true, at: Date.now() }));
  } catch {
    // A browser that keeps nothing: they are signed in when they come back, and press again.
  }
};
const takeMeant = (): boolean => {
  try {
    const kept = JSON.parse(localStorage.getItem(MEANT_KEY) ?? "null") as { id?: unknown; like?: unknown; at?: unknown } | null;
    if (!kept) return false;
    // Whatever it was, it is used up: meant for this work a moment ago, or stale, or another's.
    localStorage.removeItem(MEANT_KEY);
    return kept.id === id && kept.like === true && typeof kept.at === "number" && Date.now() - kept.at < MEANT_FOR;
  } catch {
    return false;
  }
};

type Shown = { title: string; author?: string; kind: Kind; clocked: boolean; me: Who; more: HTMLElement };

/**
 * Likes and comments, where the site keeps them: a heart on the bar, what was said in a dialog, and — once the work
 * has been read to its end or the game has ended — the card that asks for a like, a word on X and a work of one's own.
 * Every word of somebody else's is set as text, and no picture of theirs is fetched.
 */
async function talk(shown: Shown): Promise<void> {
  const first = await api("GET", `/games/${id}/comments`).catch(() => null);
  // A site that keeps none (no database) answers otherwise: the page is as it was.
  if (first?.status !== 200 || !Array.isArray(first.body.comments)) return;
  let state = first.body as Talk;
  const { me } = shown;
  // Reports by somebody signed in, where there is a way to sign in; a site without one reports as it always did.
  community = first.body.signIn === true;
  const signIn = (): HTMLAnchorElement => {
    const go = el("a", "sh-button sh-main", t("signInToTalk"));
    go.id = "talk-sign-in";
    go.href = signInAddress();
    return go;
  };
  // Counted once a visit each: opened, ended, shared on, left to make one's own (3.9). No person, no address.
  const counted = new Set<string>();
  const seen = (what: "open" | "end" | "share" | "make"): void => {
    if (counted.has(what)) return;
    counted.add(what);
    void api("POST", `/games/${id}/seen`, { what }).catch(() => null);
  };
  seen("open");

  // Whether whoever is here may like and speak: the site knows they played, or this browser does (and says so to the
  // site before the like), or the work is theirs.
  const may = (): boolean => state.played || playedHere() > 0;
  const tellPlayed = async (): Promise<void> => {
    if (state.played || !me.user || playedHere() === 0) return;
    const answer = await api("POST", `/games/${id}/played`, { ended: playedHere() === 2 }).catch(() => null);
    if (answer?.status === 200) state = { ...state, played: true };
  };
  const notYet = (): string => t(shown.kind === "novel" ? "readFirst" : "playFirst");

  const like = el("button", "sh-button sh-quiet sh-like");
  like.id = "like";
  const open = el("button", "sh-menu-item");
  open.id = "comments";
  const bigLike = el("button", "sh-button sh-like sh-end-like");
  bigLike.id = "end-like";
  const endOpen = el("button", "sh-button sh-quiet");
  endOpen.id = "end-comments";
  const note = el("p", "sh-end-note");
  note.id = "end-note";
  // A word said for a moment under the bar: why a heart does nothing yet.
  const told = el("div", "sh-told");
  told.id = "told";
  told.setAttribute("role", "status");
  let telling = 0;
  const tell = (words: string): void => {
    told.textContent = words;
    told.classList.add("sh-show");
    window.clearTimeout(telling);
    telling = window.setTimeout(() => told.classList.remove("sh-show"), 3600);
  };
  const show = () => {
    const heart = state.likedByMe ? "♥" : "♡";
    like.textContent = `${heart} ${state.likeCount}`;
    bigLike.textContent = `${heart} ${t("like")} ${state.likeCount}`;
    for (const button of [like, bigLike]) {
      button.setAttribute("aria-label", t("like"));
      button.setAttribute("aria-pressed", String(state.likedByMe));
      button.classList.toggle("sh-liked", state.likedByMe);
      // Not theirs to press yet: dimmed, and a press says why.
      button.classList.toggle("sh-not-yet", !state.likedByMe && !may());
    }
    like.dataset.may = String(may());
    open.textContent = `${t("comments")} ${state.commentCount}`;
    endOpen.textContent = `${t("comments")} ${state.commentCount}`;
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
    // Somebody who has not played reads what was said, and is told what it takes to say something.
    words.disabled = post.disabled = !may();
    words.placeholder = may() ? t("say") : notYet();
    list.replaceChildren();
    if (state.comments.length === 0) list.append(el("li", "sh-hint", t("noComments")));
    for (const comment of state.comments) {
      const item = el("li", "sh-comment");
      const by = el(comment.handle ? "a" : "span", "sh-comment-who", comment.handle ? `@${comment.handle}` : comment.displayName);
      if (by instanceof HTMLAnchorElement) {
        by.href = `https://x.com/${comment.handle}`;
        by.target = "_blank";
        by.rel = "noopener";
      }
      const head = el("div", "sh-comment-head");
      head.append(by, el("span", "sh-comment-when", comment.createdAt.slice(0, 10)));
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
  /** Sets the like as wanted. Somebody signed out is sent to sign in, and what they meant is done when they are back. */
  const setLike = async (wanted: boolean): Promise<void> => {
    if (wanted && !may()) return tell(notYet());
    if (!me.user && me.signIn) {
      if (wanted) keepMeant();
      tell(t("likeSignIn"));
      location.assign(signInAddress());
      return;
    }
    like.disabled = bigLike.disabled = true;
    if (wanted) await tellPlayed();
    const answer = await api("POST", `/games/${id}/like`, { liked: wanted }).catch(() => null);
    like.disabled = bigLike.disabled = false;
    if (answer?.status === 200) state = { ...state, likeCount: Number(answer.body.likeCount), likedByMe: answer.body.likedByMe === true };
    else if (answer?.status === 401) {
      askIn();
      dialog.showModal();
    } else if (answer?.status === 403 && answer.body.played === false) tell(notYet());
    show();
  };
  like.onclick = bigLike.onclick = () => void setLike(!state.likedByMe);
  post.onclick = async () => {
    if (!words.value.trim()) return words.focus();
    post.disabled = true;
    problem.textContent = "";
    await tellPlayed();
    const answer = await api("POST", `/games/${id}/comments`, { body: words.value }).catch(() => null);
    post.disabled = false;
    if (answer?.status === 201) {
      state = { ...state, comments: answer.body.comments as Comment[], commentCount: Number(answer.body.commentCount) };
      words.value = "";
      fill();
    } else if (answer?.status === 401) askIn();
    else problem.textContent = String(answer?.body.error ?? "");
  };
  open.onclick = endOpen.onclick = () => {
    fill();
    dialog.showModal();
  };
  document.body.append(dialog, told);
  show();
  shown.more.before(like);
  // (Under making one's own, which is the list's first line.)
  shown.more.querySelector("#make-own")!.after(open);

  // The card of the end (3.3): under the work, never over its last words. A like, large; a word about it on X; and
  // the main thing — that whoever read this can make one, with nothing but a ChatGPT account.
  const end = el("section", "sh-end");
  end.id = "end";
  end.hidden = true;
  const share = el("a", "sh-button", t("shareOnX"));
  share.id = "end-share";
  share.target = "_blank";
  share.rel = "noopener";
  const at = `${location.origin}${location.pathname}`;
  const said = t(shown.author ? "shareWords" : "shareWordsNoMaker")
    .replace("{title}", shown.title)
    .replace("{by}", `${t("by")} ${shown.author ?? ""}`);
  share.href = `https://x.com/intent/post?text=${encodeURIComponent(said)}&url=${encodeURIComponent(at)}`;
  share.onclick = () => seen("share");
  const make = el("a", "sh-button sh-main", t("makeYours"));
  make.id = "end-make";
  make.href = makeAddress(shown.kind);
  make.onclick = () => seen("make");
  const fold = el("button", "sh-button sh-quiet sh-end-fold", "×");
  fold.id = "end-fold";
  fold.setAttribute("aria-label", t("foldAway"));
  fold.onclick = () => (end.hidden = true);
  const ask = el("p", "sh-end-ask", t("endedAsk"));
  const three = el("div", "sh-end-three");
  three.append(bigLike, share, make);
  const small = el("div", "sh-end-small");
  const remix = el("a", "sh-button sh-quiet", t("remixThis"));
  remix.id = "end-remix";
  remix.href = `/make?from=${id}`;
  small.append(endOpen, remix);
  // The maker's other works: one more thing to play, for somebody who liked this one.
  const theirs = makerPage(shown.author);
  if (theirs) {
    const by = el("a", "sh-button sh-quiet", t("moreBy").replace("{who}", shown.author!));
    by.id = "end-more-by";
    by.href = theirs;
    small.append(by);
  }
  end.append(fold, ask, three, note, small);
  stage.after(end);

  // To its maker alone: whether the work is on their page (Phase 2). It is there from the start, and theirs to take off.
  if (state.mine) {
    const inMenu = el("button", "sh-menu-item");
    inMenu.id = "show-mine";
    const atEnd = el("button", "sh-button sh-quiet");
    atEnd.id = "end-show-mine";
    const say = (): void => {
      for (const button of [inMenu, atEnd]) {
        button.textContent = t(state.shown ? "hideIt" : "showIt");
        button.setAttribute("aria-pressed", String(state.shown === true));
      }
    };
    inMenu.onclick = atEnd.onclick = async () => {
      inMenu.disabled = atEnd.disabled = true;
      const answer = await api("POST", `/games/${id}/shown`, { shown: !state.shown }).catch(() => null);
      inMenu.disabled = atEnd.disabled = false;
      if (answer?.status !== 200) return tell(String(answer?.body.error ?? ""));
      state = { ...state, shown: answer.body.shown === true };
      say();
      tell(t(state.shown ? "shownNow" : "hiddenNow"));
    };
    say();
    open.after(inMenu);
    small.append(atEnd);
  }
  document.getElementById("make-own")?.addEventListener("click", () => seen("make"));

  const marked = async (level: number): Promise<void> => {
    playedNow = Math.max(playedNow, level);
    if (playedHere() <= level) {
      try {
        localStorage.setItem(playedKey, String(level));
      } catch {
        // Kept by nothing: the site is still told, for somebody signed in.
      }
    }
    if (me.user && (!state.played || level === 2)) {
      const answer = await api("POST", `/games/${id}/played`, { ended: level === 2 }).catch(() => null);
      if (answer?.status === 200) state = { ...state, played: true };
    }
    show();
  };
  // The play is watched from outside, by what the shell writes of it — whether it has an outcome, and how many inputs
  // it has taken: this page knows nothing of the game's rules.
  let reached = 0;
  const enough = PLAYED_AFTER * (shown.clocked ? BY_ITSELF : 1);
  const look = (): void => {
    const player = stage.querySelector(".gs-player");
    const inputs = Number(player?.getAttribute("data-inputs")) || 0;
    const level = /"outcome":\{/.test(player?.getAttribute("data-state") ?? "") ? 2 : shown.kind !== "novel" && inputs >= enough ? 1 : 0;
    if (level <= reached) return;
    reached = level;
    void marked(level);
    if (level < 2) return;
    seen("end");
    told.classList.remove("sh-show");
    end.hidden = false;
    like.classList.add("sh-nudge");
  };
  new MutationObserver(look).observe(stage, { subtree: true, attributes: true, attributeFilter: ["data-state", "data-inputs"] });
  // (The work was playable while the site was being asked what was said of it: what happened meanwhile is seen now.)
  look();

  // Back from signing in, with a like meant before leaving (3.4): the site is told of the play this browser saw, the
  // like is set, and the card of the end is here at once — the play itself is not gone through again.
  await tellPlayed();
  show();
  if (takeMeant() && me.user && may()) {
    await setLike(true);
    end.hidden = false;
    if (state.likedByMe) note.textContent = t("likeIn");
  }
}

/** A maker's page, for a maker who is somebody signed in ("@handle"); nothing for a name somebody chose. */
const makerPage = (author: string | undefined): string | null => (author && /^@[A-Za-z0-9_]{1,15}$/.test(author) ? `/games/${author.slice(1)}` : null);

/** Where making one's own begins, for a work of this kind. */
const makeAddress = (kind: Kind): string => `/make?kind=${kind}`;

async function start(): Promise<void> {
  // The site's name first on the bar, and the way to the rest of it — there whether or not the work is.
  bar.append(brand());
  const [answer, me] = await Promise.all([id ? api("GET", `/games/${id}`).catch(() => null) : null, whoIsIn()]);
  const kind = answer?.status === 200 ? kindOf(answer.body.game) : "game";
  const right = accountEnd(me, [menuLink("me-make", t("makeYoursShort"), makeAddress(kind))]);
  if (answer?.status !== 200) {
    if (right) bar.append(el("span", "sh-gap"), right);
    return message(t("gone"));
  }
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
  // The work's title and its maker stand together: beside the site's name where there is room, on a row of their
  // own on a telephone. A maker signed in is the way to their page, where their other works are.
  const about = el("span", "sh-about");
  about.id = "about";
  const name = el("strong", "sh-work", title);
  name.id = "work-title";
  const who = el("span", "sh-who");
  who.id = "who";
  const page = makerPage(author);
  if (author && page) {
    const link = el("a", "", author);
    link.id = "maker-link";
    link.href = page;
    link.title = t("moreBy").replace("{who}", author);
    who.append(`${t("by")} `, link);
  } else {
    who.textContent = author ? `${t("by")} ${author}` : "";
    if (author) who.title = t("said");
  }
  about.append(name, who);
  // What is not the main way is under one button: what was said, changing this work, reporting it, where it came
  // from, and that a user made it. Making one's own is the first line of it.
  const own = menuLink("make-own", t("makeYours"), makeAddress(kind), true);
  const remix = menuLink("remix", t("remixThis"), `/make?from=${id}`);
  const flag = el("button", "sh-menu-item", t("report"));
  flag.id = "report";
  flag.onclick = report;
  const items: HTMLElement[] = [own, remix, flag];
  if (from) {
    const parent = menuLink("from", `${t("from")} ${from.title}${from.author ? ` (${from.author})` : ""}`, `/p/${from.id}`);
    items.push(parent);
  }
  const notice = el("p", "sh-menu-words", t("userMade"));
  notice.id = "notice";
  items.push(notice);
  const more = menu("more", "⋯", t("more"), items);
  bar.append(about, el("span", "sh-gap"), more);
  if (right) bar.append(right);

  const problems = problemsOf({ game, levels });
  if (problems.length > 0) return message(t("broken"), problems);
  playBundle(stage, { game, levels, ...(assets ? { assets } : {}) });
  void talk({ title, ...(author ? { author } : {}), kind, clocked: (game as { clock?: unknown } | null)?.clock !== undefined, me, more });
}
void start();
