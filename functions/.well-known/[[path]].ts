// Where an assistant's host reads how to sign somebody in (share/oauth.ts): /.well-known/oauth-protected-resource
// and /.well-known/oauth-authorization-server. Anything else under /.well-known/ is the site's files, if any.
import type { Env } from "../../share/api.ts";
import { oauth } from "../../share/oauth.ts";

export const onRequest = async (context: { request: Request; env: Env; next: () => Promise<Response> }): Promise<Response> =>
  (await oauth(context.request, context.env)) ?? context.next();
