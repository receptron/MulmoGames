// Everything under /api/ on the site that shows only what is finished: the boards of scores, signing in, and the
// sharing service — what people make is shared here, by somebody signed in. The same service as the whole site's
// (../../../functions/api), kept in the same places; the MCP server is beside it (../mcp.ts).
import { handle, type Env } from "../../../share/api.ts";
import { dailyPuzzles } from "../../../share/daily-puzzles.ts";
import { heldGames } from "../../../share/held-games.ts";
import { ranked } from "../../../share/ranked.ts";

export const onRequest = (context: { request: Request; env: Env }): Promise<Response> =>
  handle(context.request, { ...context.env, ranked, held: heldGames, puzzles: dailyPuzzles });
