// The MCP server at /mcp, as the whole site serves it — here with somebody signed in through the assistant's host
// (share/oauth.ts), so a game shared from a conversation is theirs, at /games/<handle>/<id>.
export { onRequest } from "../../functions/mcp.ts";
