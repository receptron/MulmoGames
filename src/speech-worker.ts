// Makes speech of YomiScript off the page's own thread: Kokoro-82M run by onnxruntime-web. The model is fetched
// once — from the site this file came from, which hands it on (share/voice.ts), or from the one place it is published
// where there is no such site behind the page — and kept by the browser; a game cannot name another. Asked with
// { id, yomi, voice }, it answers { id, samples, rate } or { id, error }; while the model is on its way it tells
// how far ({ progress }). { id, first } moves a line still waiting to the head of the queue;
// { drop } forgets every line still waiting.
import { Engine, KOKORO_MODELS_URL, KokoroKatarite, W16, WEBGPU_DEC, type Ort } from "@yomiscript/kokoro";

type Asked = { id: number; yomi: string; voice: string } | { id: number; first: true } | { drop: true };
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<Asked>) => void) | null;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
};

/** The only files ever asked for: the three parts of the model, and voices by their plain names. */
const FILE = /^(models\/(enc|f0n|dec)_w16\.onnx|voices\/[a-z]{2}_[a-z]+\.bin)$/;
/** About how much the model's three parts weigh, in bytes: what the progress is measured against. */
const WEIGHT = 163_350_030;
const KEPT = "mulmogames-kokoro-v1";
/**
 * This site's own address for the model. A game inside an assistant's conversation may ask no other, and this file
 * may have been started from a page of another origin (src/speech.ts), so everything is asked for by where this
 * file is, never by where the page is.
 */
const HERE = new URL(/* @vite-ignore */ "/api/voice/", import.meta.url).href;
const here = (path: string): string => new URL(path, import.meta.url).href;

let fetched = 0;
let told = 0;
const progress = (bytes: number, part: boolean) => {
  if (!part) return;
  fetched += bytes;
  const now = Math.min(1, fetched / WEIGHT);
  if (now - told < 0.01 && now < 1) return;
  told = now;
  scope.postMessage({ progress: now });
};

async function body(response: Response, part: boolean): Promise<ArrayBuffer> {
  if (!response.body) {
    const all = await response.arrayBuffer();
    progress(all.byteLength, part);
    return all;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
    progress(value.byteLength, part);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.byteLength;
  }
  return all.buffer;
}

async function load(path: string): Promise<ArrayBuffer> {
  if (!FILE.test(path)) throw new Error(`not a file of the model: ${path}`);
  const url = KOKORO_MODELS_URL + path;
  const part = path.startsWith("models/");
  // A browser that keeps nothing (a private window, a frame of another page) fetches it each visit.
  const kept = await (async () => {
    try {
      return await caches.open(KEPT);
    } catch {
      return null;
    }
  })();
  const had = await kept?.match(url);
  if (had) return body(had, part);
  // The site first; where it has no such address (a page served with nothing behind it), the place it is published.
  const response = await fetch(HERE + path).then(
    (answer) => (answer.ok ? answer : fetch(url)),
    () => fetch(url),
  );
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  if (kept) {
    try {
      await kept.put(url, response.clone());
    } catch {
      // No room to keep it: it is used all the same.
    }
  }
  return body(response, part);
}

/** Whether this browser has a graphics processor the synthesizer may use: its largest part is then several times faster. */
async function graphics(): Promise<boolean> {
  try {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu;
    return gpu !== undefined && (await gpu.requestAdapter()) !== null;
  } catch {
    return false;
  }
}

type Runtime = { env: { wasm: { wasmPaths?: unknown; wasmBinary?: unknown; numThreads?: number } } };
/** The runtime that uses the graphics processor, or the plain one: only the one used is fetched. */
async function runtime(fast: boolean): Promise<{ ort: Runtime; wasm: string; mjs: string }> {
  if (fast) {
    const [ort, wasm, mjs] = await Promise.all([
      import("onnxruntime-web/webgpu"),
      import("onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url"),
      import("onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url"),
    ]);
    return { ort, wasm: here(wasm.default), mjs: here(mjs.default) };
  }
  const [ort, wasm, mjs] = await Promise.all([
    import("onnxruntime-web/wasm"),
    import("onnxruntime-web/ort-wasm-simd-threaded.wasm?url"),
    import("onnxruntime-web/ort-wasm-simd-threaded.mjs?url"),
  ]);
  return { ort, wasm: here(wasm.default), mjs: here(mjs.default) };
}

/**
 * The runtime's own code, from its file. The one that uses the graphics processor is larger than a host of pages may
 * serve in one file, so a build packs it (playground/vite.config.ts): it is known by its first bytes and unpacked here.
 */
async function code(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`the synthesizer's runtime: ${response.status}`);
  const bytes = await response.arrayBuffer();
  const head = new Uint8Array(bytes, 0, 2);
  if (head[0] !== 0x1f || head[1] !== 0x8b) return bytes;
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

async function engineOf(fast: boolean): Promise<Engine> {
  const { ort, wasm, mjs } = await runtime(fast);
  // Its own threads start from its own file: left to find it, they would start from this one.
  if (fast) {
    ort.env.wasm.wasmBinary = await code(wasm);
    ort.env.wasm.wasmPaths = { mjs };
  } else ort.env.wasm.wasmPaths = { wasm, mjs };
  // More threads need a page isolated from other origins, which a game inside somebody's page is not.
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  return new Engine(ort as unknown as Ort, load).init(fast ? { suffix: W16, executionProviders: WEBGPU_DEC } : { suffix: W16 });
}

let speaker: Promise<KokoroKatarite> | undefined;
const ready = (): Promise<KokoroKatarite> =>
  (speaker ??= (async () => {
    const fast = await graphics();
    // A graphics processor that turns out not to run the model leaves the plain way, as before.
    let by = fast ? "webgpu" : "wasm";
    const engine = await (fast ? engineOf(true).catch(() => ((by = "wasm"), engineOf(false))) : engineOf(false));
    scope.postMessage({ progress: 1, by });
    return new KokoroKatarite(engine);
  })());

// Speech once made is kept by the browser, by what was said and in which voice: a line met again — on this visit or
// the next — is not made again, and a game played before speaks without the model being fetched at all.
const SAID = "mulmogames-speech-v1";
const MOST_SAID = 400;
const said = (): Promise<Cache | null> =>
  caches.open(SAID).then(
    (cache) => cache,
    () => null,
  );
async function addressOf(line: { yomi: string; voice: string }): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${line.voice}\n${line.yomi}`));
  return `https://speech.invalid/${[...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}
async function recall(address: string): Promise<{ samples: Float32Array; rate: number } | null> {
  const had = await (await said())?.match(address);
  const rate = Number(had?.headers.get("x-rate"));
  if (!had || !(rate > 0)) return null;
  const whole = new Int16Array(await had.arrayBuffer());
  const samples = new Float32Array(whole.length);
  for (let i = 0; i < whole.length; i++) samples[i] = whole[i]! / 32767;
  return { samples, rate };
}
async function keep(address: string, samples: Float32Array, rate: number): Promise<void> {
  const cache = await said();
  if (!cache) return;
  const whole = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) whole[i] = Math.round(Math.max(-1, Math.min(1, samples[i]!)) * 32767);
  await cache.put(address, new Response(whole.buffer, { headers: { "x-rate": String(rate), "content-type": "application/octet-stream" } }));
  // The oldest go when there are too many.
  const all = await cache.keys();
  for (const old of all.slice(0, Math.max(0, all.length - MOST_SAID))) await cache.delete(old);
}

// One line at a time, the one asked for last first: that is the line on the screen.
const waiting: { id: number; yomi: string; voice: string }[] = [];
let busy = false;
async function next(): Promise<void> {
  if (busy) return;
  const line = waiting.pop();
  if (!line) return;
  busy = true;
  try {
    const address = await addressOf(line).catch(() => "");
    const had = address ? await recall(address).catch(() => null) : null;
    if (had) scope.postMessage({ id: line.id, samples: had.samples, rate: had.rate }, [had.samples.buffer]);
    else {
      const speech = await (await ready()).speak(line.yomi, { voice: line.voice });
      const samples = Float32Array.from(speech.samples);
      if (address) await keep(address, samples, speech.sampleRate).catch(() => undefined);
      scope.postMessage({ id: line.id, samples, rate: speech.sampleRate }, [samples.buffer]);
    }
  } catch (error) {
    scope.postMessage({ id: line.id, error: error instanceof Error ? error.message : String(error) });
  }
  busy = false;
  void next();
}

scope.onmessage = (event) => {
  const asked = event.data;
  if ("drop" in asked) {
    waiting.length = 0;
    return;
  }
  if ("first" in asked) {
    // The line now on the screen, asked for earlier among many: next, whatever was asked since.
    const at = waiting.findIndex((line) => line.id === asked.id);
    if (at >= 0) waiting.push(...waiting.splice(at, 1));
    return;
  }
  waiting.push(asked);
  void next();
};
