// The day's play of a game whose day has a secret, as the playground asks the site that holds it (share/held.ts
// answers). The page has no play of its own: it sends each input and shows what comes back. Whose play it is is the
// cookie the browser sends by itself; nothing is kept here.
import type { FrontWords } from "./front-words.ts";
import type { GameEvent, GameState } from "../src/index.ts";
import type { Held, HeldAnswer } from "../src/player.ts";

/** Where to go to sign in, and come back to the day of the game that is open. */
const signInFromHere = (game: string): string => `/api/auth/x/start?next=${encodeURIComponent(`${location.pathname}?daily#${game}`)}`;
const isJson = (response: Response | null): response is Response => Boolean(response && (response.headers.get("content-type") ?? "").includes("json"));

/** The held day of a game, for a game that has one; a site that holds none answers so, and the shell offers none. */
export function heldOf(game: string, words: Pick<FrontWords, "siteUnreachable" | "siteRefused">): Held {
  const address = `/api/daily/${encodeURIComponent(game)}`;
  return {
    async open() {
      const response = await fetch(address).catch(() => null);
      // A site with no service behind it (a build served alone) answers with a page, not with words.
      if (!isJson(response) || !response.ok) return null;
      const answer = (await response.json()) as { held?: boolean; signIn?: boolean; day?: string; state?: GameState };
      if (answer.held !== true) return null;
      if (answer.signIn) return { signIn: signInFromHere(game) };
      return answer.day && answer.state ? { day: answer.day, state: answer.state } : null;
    },
    async send(day: string, input: GameEvent) {
      const response = await fetch(address, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ day, input }) }).catch(
        () => null,
      );
      if (!isJson(response)) return { error: words.siteUnreachable };
      const answer = (await response.json()) as HeldAnswer & { error?: string; day?: string };
      if (response.ok) return answer;
      const error = answer.error ?? words.siteRefused;
      return {
        error: error[0]!.toUpperCase() + error.slice(1),
        ...(response.status === 409 && answer.day ? { day: answer.day } : {}),
        ...(answer.state ? { state: answer.state } : {}),
      };
    },
  };
}
