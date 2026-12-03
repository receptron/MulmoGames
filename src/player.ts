// The browser shell around a game: turns keys, clicks and swipes into inputs, shows the HUD and
// the result, plays sounds. Which inputs exist comes from the game's `controls`.
import { hudValues } from "./engine.ts";
import type { Frame } from "./registry.ts";
import { GridRenderer, VANISH_SECONDS } from "./render/three.ts";
import type { Game, Level } from "./schema.ts";
import { Session } from "./session.ts";
import { posOf, type Cell, type GameEvent, type GameState } from "./types.ts";

/** How long a step that only moves pieces stays on screen before the next one, in milliseconds. */
const MOVE_MS = 150;

const KEYS: Record<string, string> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right", w: "up", s: "down", a: "left", d: "right" };

let audio: AudioContext | undefined;

function playTone(tone: NonNullable<Game["sounds"]>[string]["tone"], delay: number): void {
  audio ??= new AudioContext();
  const start = audio.currentTime + delay;
  const end = start + tone.ms / 1000;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = tone.wave ?? "sine";
  osc.frequency.setValueAtTime(tone.freq, start);
  if (tone.slideTo) osc.frequency.exponentialRampToValueAtTime(tone.slideTo, end);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(0.12, start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  osc.connect(gain).connect(audio.destination);
  osc.start(start);
  osc.stop(end + 0.02);
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

export type Player = { session: () => Session; dispose: () => void };

/** Mounts a playable game in `container`. Returns a handle to stop it. */
export function mountGame(container: HTMLElement, game: Game, levels: Level[], startAt = 0): Player {
  container.replaceChildren();
  const root = el("div", "gs-player");
  root.style.background = game.theme?.background ?? "#16161e";
  const header = el("div", "gs-header");
  const title = el("div", "gs-title", game.title);
  const picker = el("select", "gs-levels");
  levels.forEach((level, i) => picker.add(new Option(`${i + 1}. ${level.title}`, String(i))));
  const hud = el("div", "gs-hud");
  header.append(title, picker, hud);
  const stage = el("div", "gs-stage");
  const canvas = el("canvas", "gs-canvas");
  canvas.tabIndex = 0;
  const overlay = el("div", "gs-overlay");
  stage.append(canvas, overlay);
  const footer = el("div", "gs-footer");
  const help = el("div", "gs-help", game.howToPlay ?? "");
  const buttons = el("div", "gs-buttons");
  footer.append(buttons, help);
  root.append(header, stage, footer);
  container.append(root);

  const renderer = new GridRenderer(canvas, game);
  let index = startAt;
  let session = new Session(game, levels[index]!);

  const show = (state: GameState, instant = false) => {
    renderer.setState(state, instant);
    hud.replaceChildren(
      ...hudValues(game, state).map((item) => {
        const chip = el("span", "gs-chip");
        chip.append(el("span", "gs-chip-label", item.label), el("span", "gs-chip-value", item.value));
        return chip;
      }),
    );
  };

  const sound = (names: string[]) =>
    names.forEach((name, i) => {
      const found = game.sounds?.[name];
      if (found) playTone(found.tone, i * 0.06);
    });

  // Steps of the last input still waiting to be shown. The session is already at the final state;
  // only the picture lags behind, so a new input may cut the rest short.
  let pending: Frame[] = [];
  let timer = 0;
  const flush = () => {
    if (pending.length === 0) return;
    clearTimeout(timer);
    sound(pending.flatMap((frame) => frame.sounds));
    pending = [];
    refresh();
  };
  const playNext = (shown: GameState) => {
    const frame = pending.shift();
    if (!frame) return refresh();
    sound(frame.sounds);
    if (pending.length === 0) return refresh();
    show(frame.state);
    const vanished = frame.state.entities.length < shown.entities.length;
    timer = window.setTimeout(() => playNext(frame.state), vanished ? VANISH_SECONDS * 1000 : MOVE_MS);
  };

  const refresh = (instant = false) => {
    show(session.state, instant);
    // A summary of the state on the element, so an automated check can read it without reaching into the page's scripts.
    const { vars, outcome: result, width, height, entities } = session.state;
    root.dataset.state = JSON.stringify({ level: index, vars, outcome: result, width, height, entities: entities.length });
    const outcome = session.state.outcome;
    overlay.replaceChildren();
    overlay.classList.toggle("gs-show", outcome !== null);
    if (outcome) {
      overlay.append(
        el("div", `gs-result gs-${outcome.result}`, outcome.result === "win" ? "Level complete" : "Out of moves"),
        el("div", "gs-message", outcome.message),
      );
      const action = el("button", "gs-button gs-primary", outcome.result === "win" && index + 1 < levels.length ? "Next level" : "Play again");
      action.onclick = () => (outcome.result === "win" && index + 1 < levels.length ? load(index + 1) : send({ type: "input.restart" }));
      overlay.append(action);
    }
  };

  const load = (next: number) => {
    clearTimeout(timer);
    pending = [];
    index = next;
    picker.value = String(index);
    session = new Session(game, levels[index]!);
    refresh(true);
    canvas.focus();
  };

  const send = (input: GameEvent) => {
    flush();
    const before = session.state;
    const result = session.send(input);
    if (result.error) console.error(`GameScript: ${result.error}`);
    if (result.frames.length > 0) {
      pending = [...result.frames];
      playNext(before);
      return;
    }
    sound(result.sounds);
    if (result.changed) refresh(input.type === "input.restart");
  };

  if (game.controls.undo) {
    const undo = el("button", "gs-button", "Undo (Z)");
    undo.onclick = () => send({ type: "input.undo" });
    buttons.append(undo);
  }
  if (game.controls.restart) {
    const restart = el("button", "gs-button", "Restart (R)");
    restart.onclick = () => send({ type: "input.restart" });
    buttons.append(restart);
  }
  picker.onchange = () => load(Number(picker.value));

  const onKey = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.target instanceof HTMLSelectElement) return;
    const dir = KEYS[event.key];
    if (dir && game.controls.dpad) send({ type: "input.move", dir });
    else if ((event.key === "z" || event.key === "u" || event.key === "Backspace") && game.controls.undo) send({ type: "input.undo" });
    else if (event.key === "r" && game.controls.restart) send({ type: "input.restart" });
    else return;
    event.preventDefault();
  };
  window.addEventListener("keydown", onKey);

  const holds = (cell: Cell, type: string | undefined) =>
    session.state.entities.some((e) => (!type || e.type === type) && posOf(e)?.x === cell.x && posOf(e)?.y === cell.y);
  let down: { x: number; y: number; cell: Cell | null } | null = null;
  canvas.onpointerdown = (event) => {
    down = { x: event.clientX, y: event.clientY, cell: renderer.cellAt(event.clientX, event.clientY) };
    canvas.setPointerCapture(event.pointerId);
  };
  canvas.onpointerup = (event) => {
    if (!down) return;
    const dx = event.clientX - down.x;
    const dy = event.clientY - down.y;
    const { cell } = down;
    down = null;
    const { pointer, drag, dpad } = game.controls;
    if (Math.hypot(dx, dy) < 12) {
      if (pointer && cell && holds(cell, pointer === true ? undefined : pointer.on)) send({ type: "input.select", cell });
      return;
    }
    const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : dy > 0 ? "down" : "up";
    if (drag && cell && holds(cell, drag.on) && (drag.dirs ?? ["up", "down", "left", "right"]).includes(dir as "up")) send({ type: "input.drag", cell, dir });
    else if (dpad) send({ type: "input.move", dir });
  };

  load(index);
  return {
    session: () => session,
    dispose: () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
      renderer.dispose();
      container.replaceChildren();
    },
  };
}
