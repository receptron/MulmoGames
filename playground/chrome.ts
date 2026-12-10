// The two ends of the bar a page of the site has (PLAY_MAKE_SHARE_PLAN.md, 3.1): the site's name at the left, a way
// home; who is signed in at the right, with what is theirs to do. A site with no signing in has the left end alone.
import { api, el, t, type Account } from "./share.ts";

/** Who is signed in (nobody: null), whether the site has a way in at all, and whether they are one of its keepers. */
export type Who = { user: Account | null; signIn: boolean; keeper?: boolean };

/** The way to sign in with X and come back to this very page. */
export const signInAddress = (): string => `/api/auth/x/start?next=${encodeURIComponent(location.pathname + location.search)}`;

export async function who(): Promise<Who> {
  const answer = await api("GET", "/auth/me").catch(() => null);
  if (answer?.status !== 200 || answer.body.signIn === false) return { user: null, signIn: false };
  return { user: (answer.body.user as Account | null) ?? null, signIn: true, ...(answer.body.keeper === true ? { keeper: true } : {}) };
}

/** The site's name: where every page of it begins. */
export function brand(): HTMLAnchorElement {
  const home = el("a", "sh-made", "MulmoGames");
  home.id = "home";
  home.href = "/";
  return home;
}

/**
 * A button that opens a short list under it (a `details`, so it works with no script of its own), closed by a press
 * anywhere else and by Escape. `items` are links, buttons and lines of words.
 */
export function menu(id: string, label: string, name: string, items: HTMLElement[]): HTMLDetailsElement {
  const box = el("details", "sh-menu");
  box.id = id;
  const button = el("summary", "sh-menu-button", label);
  button.setAttribute("aria-label", name);
  const list = el("div", "sh-menu-list");
  list.append(...items);
  box.append(button, list);
  document.addEventListener("click", (event) => {
    if (box.open && !box.contains(event.target as Node)) box.open = false;
  });
  // (A press on something in the list has done what it does; the list has no more to say.)
  list.addEventListener("click", (event) => {
    if ((event.target as HTMLElement).closest("a, button")) box.open = false;
  });
  box.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !box.open) return;
    box.open = false;
    button.focus();
  });
  return box;
}

/** The right end: the way in, or who is signed in with what is theirs under it. Nothing where there is no signing in. */
export function accountEnd(state: Who, items: HTMLElement[] = []): HTMLElement | null {
  if (!state.signIn) return null;
  if (!state.user) {
    const go = el("a", "sh-button sh-small sh-me", t("topSignIn"));
    go.id = "me-sign-in";
    go.href = signInAddress();
    return go;
  }
  const out = el("button", "sh-menu-item", t("signOut"));
  out.id = "me-sign-out";
  out.onclick = async () => {
    await api("POST", "/auth/logout").catch(() => null);
    location.reload();
  };
  const name = state.user.handle ? `@${state.user.handle}` : state.user.displayName;
  // Their own page: every work of theirs, and what was liked and said of them since they last looked.
  const works = state.user.handle ? [menuLink("me-works", t("myWorks"), `/games/${state.user.handle}`)] : [];
  // A keeper's way to the keeper's pages.
  const keeper = state.keeper ? [menuLink("me-keeper", t("keeperPages"), "/admin")] : [];
  const box = menu("me", name, name, [...works, ...items, ...keeper, out]);
  box.classList.add("sh-me");
  if (works[0]) void news(box, works[0]);
  return box;
}

/** Says beside "My works", and by a mark on the button, that there is something new of one's works. */
async function news(box: HTMLElement, link: HTMLElement): Promise<void> {
  const answer = await api("GET", "/me/news").catch(() => null);
  const count = answer?.status === 200 ? Number(answer.body.likes) + Number(answer.body.comments) : 0;
  if (!(count > 0)) return;
  const mark = el("span", "sh-news", t("newsCount").replace("{n}", String(count)));
  mark.id = "me-news";
  link.append(" ", mark);
  box.classList.add("sh-has-news");
}

/** A link as a line of a menu. */
export function menuLink(id: string, words: string, href: string, main = false): HTMLAnchorElement {
  const link = el("a", `sh-menu-item${main ? " sh-menu-main" : ""}`, words);
  link.id = id;
  link.href = href;
  return link;
}
