// The voice's maker in a frame: a page of this site with nothing to see, put into a game played inside an assistant's
// conversation where the host's policy does not let the view itself start the synthesizer (src/speech.ts). It hands
// what it is asked ({ voice: … } from the page that holds it) to the thread that makes the speech, and what the thread
// answers back. All it can be made to do, by whoever holds it, is turn YomiScript into sound on this machine.
import makerFile from "../src/speech-worker.ts?worker&url";

const holder = window.parent;
if (holder !== window) {
  const tell = (voice: unknown, transfer: Transferable[] = []): void => holder.postMessage({ voice }, "*", transfer);
  try {
    const thread = new Worker(new URL(makerFile, import.meta.url), { type: "module" });
    thread.onmessage = (event: MessageEvent<{ samples?: Float32Array }>) => tell(event.data, event.data.samples ? [event.data.samples.buffer] : []);
    thread.onerror = () => tell({ lost: true });
    window.addEventListener("message", (event: MessageEvent<{ voice?: unknown }>) => {
      const asked = event.data?.voice;
      if (event.source === holder && typeof asked === "object" && asked !== null) thread.postMessage(asked);
    });
    tell({ there: true });
  } catch {
    tell({ lost: true });
  }
}
