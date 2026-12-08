// Everything under /api/ on the site: the sharing service, kept in a KV namespace bound as GAMES, and the boards of
// scores, kept in a D1 database bound as SCORES.
import { handle, type Env } from "../../share/api.ts";
import { dailyPuzzles } from "../../share/daily-puzzles.ts";
import { heldGames } from "../../share/held-games.ts";
import { ranked } from "../../share/ranked.ts";

export const onRequest = (context: { request: Request; env: Env }): Promise<Response> =>
  handle(context.request, { ...context.env, ranked, held: heldGames, puzzles: dailyPuzzles });
