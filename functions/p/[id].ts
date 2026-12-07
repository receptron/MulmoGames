// Standalone shared-game page at /p/<id>: serves play.html with dynamic Open Graph meta tags
// for the shared work so links preview cleanly in messengers while staying unlisted (noindex).
import type { Env } from "../../share/api.ts";
import { renderPlayPage } from "../../share/ogp.ts";

type Assets = { fetch(request: Request | string): Promise<Response> };

export const onRequestGet = (context: { request: Request; env: Env & { ASSETS: Assets }; params: { id?: string } }): Promise<Response> => {
  const page = async (): Promise<string> => (await context.env.ASSETS.fetch(new URL("/play.html", context.request.url).toString())).text();
  return renderPlayPage(context.request, { ...context.env, page }, String(context.params.id ?? ""));
};
