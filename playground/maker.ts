// A maker's page, /games/<handle> (PLAY_MAKE_SHARE_PLAN.md, Phase 2): who it is and the works they put here. To the
// maker it is also "My works": every work of theirs, each put on the page or taken off, and what is new of them.
// Every word somebody wrote is set as text; the one picture fetched of a work is its cover, from this site.
import { accountEnd, who as whoIsIn } from "./chrome.ts";
import { markLanguage } from "./language.ts";
import { api, el, t, type Word } from "./share.ts";

markLanguage();

type Work = {
  id: string;
  title: string;
  kind: string;
  path: string;
  author?: string;
  cover?: string;
  likeCount: number;
  commentCount: number;
  shown?: boolean;
};

const handle = decodeURIComponent(location.pathname.split("/").filter(Boolean)[1] ?? "");
const page = document.getElementById("page")!;
const top = el("div", "sh-top");
const heading = el("h1");
const home = el("a", "", "MulmoGames");
home.href = "/";
heading.append(home, ` · @${handle}`);
top.append(heading);
page.append(top);

const KIND: Record<string, Word> = { novel: "isNovel", rpg: "isRpg", game: "isGame" };

/** One work as a card: its cover (or its kind, where it has none), its title, what it is and how it was liked. */
function card(work: Work, by: boolean): HTMLElement {
  const item = el("li", "mk-card");
  item.dataset.id = work.id;
  const link = el("a", "mk-link");
  link.href = work.path;
  const kind = t(KIND[work.kind] ?? "isGame");
  if (work.cover) {
    const picture = el("img", "mk-cover");
    picture.src = work.cover;
    picture.alt = "";
    picture.loading = "lazy";
    link.append(picture);
  } else link.append(el("span", "mk-cover mk-blank", kind));
  link.append(el("span", "mk-title", work.title));
  const about = el("span", "mk-about", [kind, ...(by && work.author ? [work.author] : []), `♥ ${work.likeCount}`, `💬 ${work.commentCount}`].join(" · "));
  item.append(link, about);
  return item;
}

function grid(id: string, works: Work[], by = false): HTMLUListElement {
  const list = el("ul", "mk-grid");
  list.id = id;
  list.append(...works.map((work) => card(work, by)));
  return list;
}

const makeOne = (): HTMLAnchorElement => {
  const link = el("a", "sh-button sh-main", t("makeAnother"));
  link.id = "maker-make";
  link.href = "/make?kind=novel";
  return link;
};

/** The page as its maker sees it: every work, each on the page or off it; what is new; what they liked. */
async function mine(): Promise<void> {
  const answer = await api("GET", "/me/works").catch(() => null);
  if (answer?.status !== 200) return;
  const works = answer.body.works as Work[];
  const news = answer.body.news as { likes: number; comments: number };
  const box = el("section");
  box.id = "mine";
  box.append(el("h2", "", t("myWorks")), el("p", "sh-lead", t("mineLead")));
  if (news.likes + news.comments > 0) {
    const line = el("p", "sh-note", t("newsLine").replace("{likes}", String(news.likes)).replace("{comments}", String(news.comments)));
    line.id = "news";
    box.append(line);
    // Seen now: what comes after this is the news of the next visit.
    void api("POST", "/me/news", { at: answer.body.at }).catch(() => null);
  }
  if (works.length === 0) box.append(el("p", "sh-hint", t("mineNone")));
  const list = grid("my-works", works);
  for (const work of works) {
    const item = list.querySelector<HTMLElement>(`[data-id="${work.id}"]`)!;
    const toggle = el("button", "sh-button sh-small mk-shown");
    const say = (): void => {
      toggle.textContent = t(work.shown ? "shownOn" : "shownOff");
      toggle.title = t(work.shown ? "hideIt" : "showIt");
      toggle.setAttribute("aria-pressed", String(work.shown === true));
      item.classList.toggle("mk-off", !work.shown);
    };
    toggle.onclick = async () => {
      toggle.disabled = true;
      const changed = await api("POST", `/games/${work.id}/shown`, { shown: !work.shown }).catch(() => null);
      toggle.disabled = false;
      if (changed?.status === 200) work.shown = changed.body.shown === true;
      say();
    };
    say();
    const down = el("button", "sh-button sh-quiet sh-small", t("takeDown"));
    down.onclick = async () => {
      if (!window.confirm(t("sure"))) return;
      const gone = await api("DELETE", `/games/${work.id}`).catch(() => null);
      if (gone?.status === 200) item.remove();
    };
    const row = el("div", "mk-own");
    row.append(toggle, down);
    item.append(row);
  }
  box.append(list, makeOne());
  page.append(box);

  const liked = await api("GET", "/me/liked").catch(() => null);
  const likedWorks = liked?.status === 200 ? (liked.body.works as Work[]) : [];
  if (likedWorks.length === 0) return;
  const more = el("section");
  more.append(el("h2", "", t("likedTitle")), grid("liked", likedWorks, true));
  page.append(more);
}

async function start(): Promise<void> {
  const [answer, me] = await Promise.all([api("GET", `/makers/${encodeURIComponent(handle)}`).catch(() => null), whoIsIn()]);
  const right = accountEnd(me);
  if (right) top.append(right);
  if (answer?.status !== 200) {
    const nobody = el("p", "sh-hint", t("makerNobody"));
    nobody.id = "nobody";
    page.append(nobody);
    return;
  }
  const maker = answer.body as { handle: string; name: string; x: string; works: Work[] };
  heading.replaceChildren(home, ` · @${maker.handle}`);
  document.title = `@${maker.handle} — MulmoGames`;
  const who = el("p", "mk-who");
  who.id = "maker";
  const onX = el("a", "", t("makerOnX"));
  onX.href = maker.x;
  onX.target = "_blank";
  onX.rel = "noopener";
  who.append(el("strong", "", maker.name), " ", onX);
  page.append(who);

  const theirs = me.user !== null && me.user.handle.toLowerCase() === maker.handle.toLowerCase();
  if (theirs) return mine();
  page.append(el("h2", "", t("makerWorks")));
  if (maker.works.length === 0) {
    const none = el("p", "sh-hint", t("makerNone"));
    none.id = "none";
    page.append(none);
  } else page.append(grid("works", maker.works));
  page.append(makeOne());
}

void start();
