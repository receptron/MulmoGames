// A list of works people made, of one kind: /novels and /rpgs (PLAY_MAKE_SHARE_PLAN.md, Phase 3). What the site's
// keepers chose, then — to somebody signed in — the works of that kind they liked, then the way to make one's own.
import { accountEnd, who as whoIsIn } from "./chrome.ts";
import { languagePicker, markLanguage } from "./language.ts";
import { api, el, t } from "./share.ts";
import { grid, type Work } from "./works.ts";

markLanguage();

const kind = location.pathname.replace(/\/$/, "").endsWith("/rpgs") ? "rpg" : "novel";
const page = document.getElementById("page")!;
const top = el("div", "sh-top");
const heading = el("h1");
const home = el("a", "", "MulmoGames");
home.href = "/";
const name = t(kind === "rpg" ? "listRpgs" : "listNovels");
heading.append(home, ` · ${name}`);
top.append(heading);
document.title = `${name} — MulmoGames`;
const lead = el("p", "sh-lead", t(kind === "rpg" ? "listLeadRpg" : "listLeadNovel"));
// The other list is one press away.
const other = el("a", "", `${t(kind === "rpg" ? "listNovels" : "listRpgs")} →`);
other.id = "other-list";
other.href = kind === "rpg" ? "/novels" : "/rpgs";
lead.append(" ", other);
page.append(top, lead);
document.body.append(languagePicker());

async function start(): Promise<void> {
  const [answer, me] = await Promise.all([api("GET", `/lists/${kind}`).catch(() => null), whoIsIn()]);
  const right = accountEnd(me);
  if (right) top.append(right);
  const works = answer?.status === 200 ? (answer.body.works as Work[]) : [];
  page.append(el("h2", "", t("listPicks")));
  if (works.length === 0) {
    const none = el("p", "sh-hint", t("listNone"));
    none.id = "none";
    page.append(none);
  } else page.append(grid("picks", works, true));

  // Making one's own: the way this page is for.
  const make = el("section", "ls-make");
  const go = el("a", "sh-button sh-main", t("makeYours"));
  go.id = "list-make";
  go.href = `/make?kind=${kind}`;
  make.append(el("p", "sh-lead", t("listMakeLead")), go);
  page.append(make);

  if (me.user) {
    const liked = await api("GET", "/me/liked").catch(() => null);
    const mine = liked?.status === 200 ? (liked.body.works as Work[]).filter((work) => work.kind === kind) : [];
    if (mine.length > 0) {
      const more = el("section");
      more.append(el("h2", "", t("likedTitle")), grid("liked", mine, true));
      page.insertBefore(more, make);
    }
  }
}

void start();
