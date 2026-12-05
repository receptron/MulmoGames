// Makes the audio of JingleScript sounds off the page's own thread, so that a game goes on drawing while its
// sounds are being made. Asked with { id, score }, it answers { id, left, right } or { id, error }.
import { parseScore, render } from "jinglescript/browser";
import { RATE } from "./audio-rate.ts";

type Asked = { id: number; score: unknown };
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<Asked>) => void) | null;
  postMessage: (message: unknown, transfer?: Transferable[]) => void;
};

scope.onmessage = (event) => {
  const { id, score } = event.data;
  render(parseScore(score), { sampleRate: RATE })
    .then(({ audio: [left, right] }) => scope.postMessage({ id, left, right }, [left.buffer, right.buffer]))
    .catch((error: unknown) => scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) }));
};
