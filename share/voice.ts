// The voice's model, handed on from the one place it is published: a game played inside an assistant's conversation
// may ask this site and no other (the view's content security policy), so the page that makes the speech asks here.
// Only the files of the model are ever asked for — its three parts and the voices by their plain names — and what is
// handed on may be read from any origin: the view stands at its host's.

/** Where the model is published (the address `@yomiscript/kokoro` knows it by; tests/voice-file.test.ts holds the two together). */
export const PUBLISHED = "https://huggingface.co/receptron/yomiscript-kokoro/resolve/main/";
/** The only files there are: the same list the page that asks keeps (src/speech-worker.ts). */
export const VOICE_FILE = /^(models\/(enc|f0n|dec)_w16\.onnx|voices\/[a-z]{2}_[a-z]+\.bin)$/;
const PREFIX = "/api/voice/";

const OPEN = { "access-control-allow-origin": "*", "cross-origin-resource-policy": "cross-origin" };
const said = (status: number, words: string): Response =>
  new Response(words, { status, headers: { ...OPEN, "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

export async function voiceFile(request: Request, outside: (input: string) => Promise<Response> = (input) => fetch(input)): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...OPEN, "access-control-allow-methods": "GET" } });
  if (request.method !== "GET") return said(405, "Only read.");
  const url = new URL(request.url);
  const path = url.pathname.startsWith(PREFIX) ? url.pathname.slice(PREFIX.length) : "";
  if (!VOICE_FILE.test(path)) return said(404, "Not a file of the voice's model.");
  let from: Response;
  try {
    from = await outside(PUBLISHED + path);
  } catch {
    return said(502, "The voice's model could not be reached.");
  }
  if (!from.ok || !from.body) return said(502, "The voice's model could not be reached.");
  const headers = new Headers({ ...OPEN, "content-type": "application/octet-stream", "cache-control": "public, max-age=31536000, immutable" });
  const length = from.headers.get("content-length");
  // Only where what arrives is what was sent: a length of something still packed would be wrong.
  if (length && !from.headers.get("content-encoding")) headers.set("content-length", length);
  // Passed on as it arrives, never held whole: the largest part is some eighty megabytes. The browser keeps it.
  return new Response(from.body, { headers });
}
