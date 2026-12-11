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

/** "3 Dec, 14:05": when a work was shared, to the minute — several of one title are often of one day. */
const sharedAt = (at: string): string =>
  new Date(at).toLocaleString(document.documentElement.lang || "en", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

/**
 * Says of each work in a group which of them it is, in the order they were shared ("2 of 3 · 3 Dec, 14:05"), going
 * by the cards as they stand — so it is said again when one of them was taken down. One left alone is a work like
 * any other, and says nothing.
 */
export function numbered(group: HTMLElement): void {
  const cards = [...group.querySelectorAll<HTMLElement>(".mk-card")];
  const alone = cards.length < 2;
  group.classList.toggle("mk-alone", alone);
  const head = group.querySelector<HTMLElement>(".mk-same");
  if (head) head.textContent = alone ? "" : t("sameTitle").replace("{count}", String(cards.length));
  cards.forEach((one, at) => {
    const order = one.querySelector<HTMLElement>(".mk-order");
    if (!order) return;
    const when = one.dataset.created ? sharedAt(one.dataset.created) : "";
    const which = t("orderOf")
      .replace("{n}", String(at + 1))
      .replace("{count}", String(cards.length));
    order.textContent = alone ? "" : [which, when].filter(Boolean).join(" · ");
    order.dataset.order = String(at + 1);
  });
}

/** What makes two works one somebody shared again: their title, whatever its capitals and the room around it. */
const same = (work: Work): string => work.title.trim().toLowerCase();

/**
 * The works of one title together, where there are several: a row of their own in the list, the first shared first,
 * each saying which it is. The row stands where the newest of them stood.
 */
function gathered(works: Work[], by: boolean): HTMLElement[] {
  const groups = new Map<string, Work[]>();
  for (const work of works) groups.set(same(work), [...(groups.get(same(work)) ?? []), work]);
  const done = new Set<string>();
  const items: HTMLElement[] = [];
  works.forEach((work) => {
    const key = same(work);
    const all = groups.get(key)!;
    if (all.length === 1) return void items.push(card(work, by));
    if (done.has(key)) return;
    done.add(key);
    const group = el("li", "mk-group");
    const inner = el("ul", "mk-grid");
    // (The order they were shared in; where that is not known or is the same, the order of the list turned round.)
    const first = works.length - 1;
    const order = (one: Work): number => first - works.indexOf(one);
    const sorted = [...all].sort((a, b) => (a.created ?? "").localeCompare(b.created ?? "") || order(a) - order(b));
    for (const one of sorted) {
      const item = card(one, by);
      if (one.created) item.dataset.created = one.created;
      item.prepend(el("span", "mk-order"));
      inner.append(item);
    }
    group.append(el("p", "mk-same"), inner);
    numbered(group);
    items.push(group);
  });
  return items;
}

/** A list of works; `together` gathers the works of one title (one maker's works: a list of several makers' never). */
export function grid(id: string, works: Work[], by = false, together = false): HTMLUListElement {
  const list = el("ul", "mk-grid");
  list.id = id;
  list.append(...(together ? gathered(works, by) : works.map((work) => card(work, by))));
  return list;
}
