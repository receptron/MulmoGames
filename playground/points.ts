// What somebody signed in has earned, on the make page (share/redeem.ts answers): the two purses, what of the
// creator's can be spent, and — where the site offers anything — what there is to ask for and what became of what
// was asked. Every word of the site's is set as text.
import { api, el, t } from "./share.ts";

type Reward = { id: string; label: string; points: number };
type Asked = { id: string; points: number; label: string; status: string; note?: string; at: string };
type Points = {
  creator: { total: number; available: number; waiting: number };
  player: { total: number };
  vestDays: number;
  redeem: boolean;
  rewards: Reward[];
  redemptions: Asked[];
};
const STATUS = { requested: "pointsRequested", approved: "pointsApproved", fulfilled: "pointsFulfilled", rejected: "pointsRejected" } as const;
const filled = (words: string, values: Record<string, string | number>) => words.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ""));

/** The block of the page that shows them, or null where the site keeps no points or nobody is signed in. */
export async function pointsOf(): Promise<HTMLElement | null> {
  const block = el("div", "sh-points");
  block.id = "points";
  const show = async (): Promise<boolean> => {
    const answer = await api("GET", "/points").catch(() => null);
    if (answer?.status !== 200) return false;
    const points = answer.body as unknown as Points;
    const line = el("p", "sh-hint");
    line.id = "points-line";
    line.textContent =
      `${t("pointsCreator")}: ${points.creator.total} (${points.creator.available} ${t("pointsSpendable")}` +
      `${points.creator.waiting > 0 ? `, ${points.creator.waiting} ${t("pointsWaiting")}` : ""}) · ${t("pointsPlayer")}: ${points.player.total}`;
    const parts: HTMLElement[] = [line];
    if (points.creator.waiting > 0) parts.push(el("p", "sh-hint", filled(t("pointsWait"), { days: points.vestDays })));
    if (points.redeem) {
      const offered = el("div", "sh-row");
      offered.id = "rewards";
      offered.append(el("span", "sh-hint", t("pointsAsk")));
      const said = el("p", "sh-hint sh-refused");
      for (const reward of points.rewards) {
        const button = el("button", "sh-button", `${reward.label} — ${reward.points}`);
        button.dataset.reward = reward.id;
        button.disabled = reward.points > points.creator.available;
        button.onclick = async () => {
          if (!window.confirm(filled(t("pointsSure"), { label: reward.label, points: reward.points }))) return;
          button.disabled = true;
          const asked = await api("POST", "/redemptions", { reward: reward.id }).catch(() => null);
          if (asked?.status === 201) return void show();
          said.textContent = String(asked?.body.error ?? "The site could not be reached.");
          button.disabled = false;
        };
        offered.append(button);
      }
      parts.push(offered, said);
    }
    if (points.redemptions.length > 0) {
      const list = el("ul", "sh-list");
      list.id = "redemptions";
      for (const one of points.redemptions) {
        const status = STATUS[one.status as keyof typeof STATUS];
        const item = el("li", "", `${one.label} — ${one.points} · ${status ? t(status) : one.status} · ${one.at.slice(0, 10)}`);
        item.dataset.status = one.status;
        if (one.note) item.append(el("div", "sh-hint", one.note));
        list.append(item);
      }
      parts.push(el("p", "sh-hint", t("pointsAsked")), list);
    }
    block.replaceChildren(...parts);
    return true;
  };
  return (await show()) ? block : null;
}
