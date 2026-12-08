// The voice's model handed on by the site (share/voice.ts): only the model's own files, readable from any origin.
import { KOKORO_MODELS_URL } from "@yomiscript/kokoro";
import { describe, expect, test } from "vitest";
import { PUBLISHED, voiceFile } from "../share/voice.ts";

const asked: string[] = [];
const outside = async (input: string): Promise<Response> => {
  asked.push(input);
  return input.endsWith("af_sky.bin")
    ? new Response("not here", { status: 404 })
    : new Response(new Uint8Array([1, 2, 3]), { headers: { "set-cookie": "a=b" } });
};
const get = (path: string, method = "GET") => voiceFile(new Request(`https://games.example${path}`, { method }), outside);

describe("the voice's model, handed on", () => {
  test("it is fetched from where the synthesizer's own package says it is published", () => {
    expect(PUBLISHED).toBe(KOKORO_MODELS_URL);
  });

  test("a part of the model and a voice are passed on, for a page of any origin to read and a browser to keep", async () => {
    for (const path of ["models/enc_w16.onnx", "models/f0n_w16.onnx", "models/dec_w16.onnx", "voices/af_bella.bin"]) {
      const response = await get(`/api/voice/${path}`);
      expect(response.status).toBe(200);
      expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([1, 2, 3]);
      expect(response.headers.get("access-control-allow-origin")).toBe("*");
      expect(response.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
      expect(response.headers.get("cache-control")).toContain("immutable");
      // Nothing of what the other place said about itself comes along.
      expect(response.headers.get("set-cookie")).toBeNull();
      expect(asked.at(-1)).toBe(PUBLISHED + path);
    }
  });

  test("nothing else is asked for there, whatever the address says", async () => {
    const before = asked.length;
    for (const path of [
      "/api/voice/",
      "/api/voice/models/dec.onnx",
      "/api/voice/models/../../other/main/x.bin",
      "/api/voice/voices/af_bella.bin/extra",
      "/api/voice/voices/AF_BELLA.bin",
      "/api/voice/%2e%2e/config.json",
      "/api/voices/af_bella.bin",
    ])
      expect((await get(path)).status, path).toBe(404);
    expect((await get("/api/voice/voices/af_bella.bin", "POST")).status).toBe(405);
    expect(asked.length).toBe(before);
  });

  test("what the other place does not have, or does not answer, is said as that", async () => {
    expect((await get("/api/voice/voices/af_sky.bin")).status).toBe(502);
    const down = await voiceFile(new Request("https://games.example/api/voice/voices/af_bella.bin"), () => Promise.reject(new Error("down")));
    expect(down.status).toBe(502);
    expect(down.headers.get("access-control-allow-origin")).toBe("*");
  });
});
