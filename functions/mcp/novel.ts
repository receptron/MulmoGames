// The sound novel maker at /mcp/novel: the MCP server of /mcp, for one kind of work (share/novel.ts).
import { NOVEL, serve } from "../../share/mcp.ts";
import type { Env } from "../../share/api.ts";

type Assets = { fetch(request: Request | string): Promise<Response> };

export const onRequest = (context: { request: Request; env: Env & { ASSETS: Assets } }): Promise<Response> => {
  const page = async (path: string): Promise<string> => (await context.env.ASSETS.fetch(new URL(path, context.request.url).toString())).text();
  return serve(context.request, { ...context.env, guide: () => page("/authoring.md"), view: () => page("/view") }, NOVEL);
};
