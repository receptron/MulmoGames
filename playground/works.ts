// A work somebody made, as a list shows it: a card with its cover (or its kind, where it has none), its title, what
// it is and how it was liked. Every word somebody wrote is set as text; the one picture is the cover, from this site.
import { el, t, type Word } from "./share.ts";

export type Work = {
  id: string;
  title: string;
  kind: string;
  path: string;
  author?: string;
  cover?: string;
  likeCount: number;
  commentCount: number;
  created?: string;
  /** When its maker last replaced its documents, if they did. */
  updated?: string;
  shown?: boolean;
};

const KIND: Record<string, Word> = { novel: "isNovel", rpg: "isRpg", game: "isGame" };
/** What kind of work it is, in the reader's words. */
export const kindWord = (kind: string): string => t(KIND[kind] ?? "isGame");

/** "Updated 11 Dec": the day a work's maker last replaced it, in the reader's language. */
export const updatedOn = (at: string): string =>
  t("updatedOn").replace("{date}", new Date(at).toLocaleDateString(document.documentElement.lang || "en", { month: "short", day: "numeric" }));

/** One work as a card; `by` says whose it is (a list of several makers' works). */
export function card(work: Work, by: boolean): HTMLElement {
  const item = el("li", "mk-card");
  item.dataset.id = work.id;
  const link = el("a", "mk-link");
  link.href = work.path;
  const kind = kindWord(work.kind);
  if (work.cover) {
    const picture = el("img", "mk-cover");
    picture.src = work.cover;
    picture.alt = "";
    picture.loading = "lazy";
    link.append(picture);
  } else link.append(el("span", "mk-cover mk-blank", kind));
  link.append(el("span", "mk-title", work.title));
  const said = [
    kind,
    ...(by && work.author ? [work.author] : []),
    `♥ ${work.likeCount}`,
    `💬 ${work.commentCount}`,
    ...(work.updated ? [updatedOn(work.updated)] : []),
  ];
  const about = el("span", "mk-about", said.join(" · "));
  item.append(link, about);
  return item;
}

export function grid(id: string, works: Work[], by = false): HTMLUListElement {
  const list = el("ul", "mk-grid");
  list.id = id;
  list.append(...works.map((work) => card(work, by)));
  return list;
}
