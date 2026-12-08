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
/**
 * Who is signed in, asked once: on a site with signing in, somebody signed in is known by the cookie the browser
 * sends by itself, and no key is sent or kept for them. `canSignIn`: the site has signing in, and they have not.
 */
let known: Promise<{ signedIn: boolean; canSignIn: boolean }> | undefined;
const account = (): Promise<{ signedIn: boolean; canSignIn: boolean }> =>
  (known ??= fetch("/api/auth/me")
    .then((response) => (response.ok ? (response.json() as Promise<{ user?: unknown; signIn?: boolean }>) : { signIn: false }))
    .then(
      (answer) => ({ signedIn: Boolean(answer.user), canSignIn: !answer.user && answer.signIn !== false }),
      () => ({ signedIn: false, canSignIn: false }),
    ));
/** Where to go to sign in, and come back to the page as it is now: the game that is open, not the one that was. */
const signInFromHere = (): string => `/api/auth/x/start?next=${encodeURIComponent(location.pathname + location.search + location.hash)}`;
const keyed = (): Record<string, string> => {
  const key = held();
  return key ? { authorization: `Bearer ${key}` } : {};
};
const headers = async (): Promise<Record<string, string>> => ((await account()).signedIn ? {} : keyed());
/** A name that is an X handle leads to whose it is there. */
const linked = <Row extends { name: string }>(row: Row): Row & { link?: string } =>
  /^@[A-Za-z0-9_]{1,15}$/.test(row.name) ? { ...row, link: `https://x.com/${row.name.slice(1)}` } : row;

/** The boards of a game, or nothing for a game the site keeps none of. */
export function boardOf(game: string): Board | undefined {
  if (!RANKED.includes(game)) return undefined;
  return {
    async list(board) {
      const asked = new URLSearchParams({ level: String(board.level), ...(board.daily ? { daily: board.daily } : {}), limit: String(board.limit ?? 10) });
      const read = async (sent: Record<string, string>): Promise<Listed | null> => {
        const response = await fetch(`/api/scores/${game}?${asked}`, { headers: sent }).catch(() => null);
        // A site with no boards (none set up, or a build served without the service) answers with something else.
        if (!response?.ok || !(response.headers.get("content-type") ?? "").includes("json")) return null;
        const listed = (await response.json()) as Listed & { kept?: boolean };
        return listed.kept === false ? null : listed;
      };
      // Who is signed in is asked only of a site that has boards: the first time, the board is read as the key reads
      // it, and read again as the cookie does if somebody turns out to be signed in.
      const first = known === undefined;
      let listed = await read(first ? keyed() : await headers());
      if (!listed) return null;
      const { signedIn, canSignIn } = await account();
      if (first && signedIn && held()) listed = (await read({})) ?? listed;
      const own = listed.name ? linked({ name: listed.name }).link : undefined;
      return {
        ...listed,
        top: listed.top.map(linked),
        ...(own ? { link: own } : {}),
        ...(canSignIn ? { signIn: signInFromHere() } : {}),
        ...(signedIn ? { signedIn } : {}),
      };
    },
    async post(run) {
      type Answer = Posted & { key?: string; error?: string; field?: string };
      const send = async (): Promise<{ response: Response; answer: Answer }> => {
        const response = await fetch("/api/scores", {
          method: "POST",
          headers: { "content-type": "application/json", ...(await headers()) },
          body: JSON.stringify({ game, ...run }),
        });
        return { response, answer: (await response.json().catch(() => ({ error: `the site answered ${response.status}` }))) as Answer };
      };
      let { response, answer } = await send();
      // "Under what name?", asked of somebody this page took to be signed in: they have signed out elsewhere since
      // (another tab, a term that ended). Who they are is asked afresh, and the play sent as whoever they are now.
      const nameless = () => ((response.status === 400 && answer.field === "name") || response.status === 401) && run.name === undefined;
      if (nameless() && (await account()).signedIn) {
        known = undefined;
        ({ response, answer } = await send());
      }
      if (!response.ok || answer.error) return { error: answer.error ?? `the site answered ${response.status}`, ...(nameless() ? { askName: true } : {}) };
      if (answer.key) hold(answer.key);
      // The key goes no further than this browser's keeping: the shell is told the score and the places.
      return {
        score: answer.score,
        name: answer.name,
        ...(answer.daily ? { daily: answer.daily } : {}),
        all: answer.all,
        ...(answer.points ? { points: answer.points } : {}),
      };
    },
    async signOut() {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error(`the site answered ${response.status}`);
      // Who is signed in is asked afresh by the next board.
      known = undefined;
    },
  };
}
