// Everything under /api/ on the site: the sharing service, kept in a KV namespace bound as GAMES.
import { handle, type Env } from "../../share/api.ts";

export const onRequest = (context: { request: Request; env: Env }): Promise<Response> => handle(context.request, context.env);
