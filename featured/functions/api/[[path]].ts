// Everything under /api/ on the site that shows only what is finished: the boards of scores and signing in, and
// nothing else of the service — no game is shared here, so there is nothing to check, share, read or report.
import { handle, type Env } from "../../../share/api.ts";
import { ranked } from "../../../share/ranked.ts";

const BOARDS = /^\/api\/(scores|runs|players|auth)(\/|$)/;

export const onRequest = (context: { request: Request; env: Env }): Promise<Response> =>
  BOARDS.test(new URL(context.request.url).pathname)
    ? handle(context.request, {
        SCORES: context.env.SCORES,
        ADMIN_TOKEN: context.env.ADMIN_TOKEN,
        X_CLIENT_ID: context.env.X_CLIENT_ID,
        X_CLIENT_SECRET: context.env.X_CLIENT_SECRET,
        ranked,
      })
    : Promise.resolve(
        new Response(JSON.stringify({ error: "no such thing here" }), { status: 404, headers: { "content-type": "application/json; charset=utf-8" } }),
      );
