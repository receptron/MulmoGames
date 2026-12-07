// A game shared by somebody signed in, at /games/<handle>/<id>: the same page as /p/<id>, under the handle its maker
// has now. An address under another handle (one they gave up, or one mistyped) is sent on to the present one.
import type { Env } from "../../../share/api.ts";
import { renderPlayPage } from "../../../share/ogp.ts";

type Assets = { fetch(request: Request | string): Promise<Response> };

export const onRequestGet = (context: { request: Request; env: Env & { ASSETS: Assets }; params: { id?: string } }): Promise<Response> => {
  const page = async (): Promise<string> => {
    const response = await context.env.ASSETS.fetch(new URL("/play", context.request.url).toString());
    if (!response.ok) throw new Error(`play page asset returned ${response.status}`);
    return response.text();
  };
  return renderPlayPage(context.request, { ...context.env, page }, String(context.params.id ?? ""));
};
