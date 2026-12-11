// Staging-only middleware: keep search engines out of every route on staging.mulmogames.com
// while still allowing X OGP crawlers and ChatGPT MCP requests through.
export const onRequest = async (context: { next(): Promise<Response> }): Promise<Response> => {
  const response = await context.next();
  const headers = new Headers(response.headers);
  headers.set("x-robots-tag", "noindex, nofollow");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
};
