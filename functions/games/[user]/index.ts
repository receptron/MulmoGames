// A maker's page, /games/<handle>: who they are and the works they put there (share/maker.ts).
import type { Env } from "../../../share/api.ts";
import { renderMakerPage } from "../../../share/maker.ts";

type Assets = { fetch(request: Request | string): Promise<Response> };

export const onRequestGet = (context: { request: Request; env: Env & { ASSETS: Assets }; params: { user?: string } }): Promise<Response> => {
  const page = async (): Promise<string> => {
    const response = await context.env.ASSETS.fetch(new URL("/maker", context.request.url).toString());
    if (!response.ok) throw new Error(`maker page asset returned ${response.status}`);
    return response.text();
  };
  return renderMakerPage(context.request, { ...context.env, page }, String(context.params.user ?? ""));
};
