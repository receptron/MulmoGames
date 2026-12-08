// Signing an assistant in (share/oauth.ts): /oauth/register, /oauth/authorize, /oauth/token.
import type { Env } from "../../share/api.ts";
import { oauth } from "../../share/oauth.ts";

export const onRequest = async (context: { request: Request; env: Env }): Promise<Response> =>
  (await oauth(context.request, context.env)) ?? new Response("no such thing here", { status: 404 });
