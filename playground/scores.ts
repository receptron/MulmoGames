// The site's boards of scores, as the playground asks them (share/leaderboard.ts answers). The key that says whose a
// score is stays in this browser — the same one a maker holds for the games they share — and is sent with nothing else.
import type { Board, Listed, Posted } from "../src/player.ts";
import { RANKED } from "../share/ranked-ids.ts";

const KEY = "mulmogames.key";
const held = (): string | null => {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
};
const hold = (key: string): void => {
  try {
    window.localStorage.setItem(KEY, key);
  } catch {
    // A browser that keeps nothing: the score stands, and the next one asks for a name again.
  }
};
const headers = (): Record<string, string> => {
  const key = held();
  return key ? { authorization: `Bearer ${key}` } : {};
};

/** The boards of a game, or nothing for a game the site keeps none of. */
export function boardOf(game: string): Board | undefined {
  if (!RANKED.includes(game)) return undefined;
  return {
    async list(board) {
      const asked = new URLSearchParams({ level: String(board.level), ...(board.daily ? { daily: board.daily } : {}), limit: String(board.limit ?? 10) });
      const response = await fetch(`/api/scores/${game}?${asked}`, { headers: headers() }).catch(() => null);
      // A site with no boards (none set up, or a build served without the service) answers with something else.
      if (!response?.ok || !(response.headers.get("content-type") ?? "").includes("json")) return null;
      const listed = (await response.json()) as Listed & { kept?: boolean };
      return listed.kept === false ? null : listed;
    },
    async post(run) {
      const response = await fetch("/api/scores", {
        method: "POST",
        headers: { "content-type": "application/json", ...headers() },
        body: JSON.stringify({ game, ...run }),
      });
      const answer = (await response.json().catch(() => ({ error: `the site answered ${response.status}` }))) as Posted & { key?: string; error?: string };
      if (!response.ok || answer.error) return { error: answer.error ?? `the site answered ${response.status}` };
      if (answer.key) hold(answer.key);
      // The key goes no further than this browser's keeping: the shell is told the score and the places.
      return { score: answer.score, name: answer.name, ...(answer.daily ? { daily: answer.daily } : {}), all: answer.all };
    },
  };
}
