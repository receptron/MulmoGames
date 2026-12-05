// Measures how well a model writes MulmoGameScript: how often its first attempt at a game passes, and how many
// rounds of being shown its own problems it needs otherwise. The language is tuned against these numbers.
//
//   yarn eval --dir games                 judge games already on disk (<dir>/<id>/game.json + levels/*.json)
//   yarn eval --generate                  ask Claude for each game in eval/prompts.json, judge, let it mend
//   yarn eval --generate --only cards --repairs 3 --out eval/runs/try1
//
// --generate calls the Claude API and costs money. It needs credentials the SDK can find
// (`ant auth login`, or ANTHROPIC_API_KEY — in the shell or in a `.env` file here). The model is
// MULMOGAMESCRIPT_EVAL_MODEL, or the default below.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { judge, type Verdict } from "../src/judge.ts";
import { build } from "./make-docs.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
// A `.env` beside package.json may hold the key and the model. What the shell already set wins over it.
if (existsSync(join(ROOT, ".env"))) process.loadEnvFile(join(ROOT, ".env"));
// An empty key would hide a sign-in the SDK could have found by itself.
if (process.env.ANTHROPIC_API_KEY === "") delete process.env.ANTHROPIC_API_KEY;
const MODEL = process.env.MULMOGAMESCRIPT_EVAL_MODEL ?? "claude-opus-5-5";

type Task = { id: string; prompt: string };
type Candidate = { game: unknown; levels: unknown[] };
type Round = { verdict: Verdict; inputTokens: number; outputTokens: number; cachedTokens: number; stop: string | null };
export type Result = { id: string; rounds: Round[]; firstPass: boolean; passed: boolean };

const flag = (name: string): string | undefined => {
  const at = process.argv.indexOf(`--${name}`);
  return at < 0 ? undefined : (process.argv[at + 1] ?? "");
};
const has = (name: string) => process.argv.includes(`--${name}`);
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

/** A game on disk, as the playground keeps them. */
function fromDisk(folder: string): Candidate {
  const levels = join(folder, "levels");
  return {
    game: readJson(join(folder, "game.json")),
    levels: existsSync(levels)
      ? readdirSync(levels)
          .filter((name) => name.endsWith(".json"))
          .sort()
          .map((name) => readJson(join(levels, name)))
      : [],
  };
}

/** The JSON object in a reply: the model is asked for one alone, but a fence or a sentence around it is forgiven. */
export function candidateIn(text: string): Candidate | string {
  const from = text.indexOf("{");
  const to = text.lastIndexOf("}");
  if (from < 0 || to <= from) return 'reply: no JSON object found — answer with one JSON object { "game": …, "levels": [ … ] } and nothing else';
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(from, to + 1));
  } catch (error) {
    return `reply: the JSON does not parse — ${error instanceof Error ? error.message : String(error)}`;
  }
  const { game, levels } = (parsed ?? {}) as { game?: unknown; levels?: unknown };
  if (typeof game !== "object" || game === null || !Array.isArray(levels)) return 'reply: expected { "game": { … }, "levels": [ { … } ] }';
  return { game, levels };
}

const SYSTEM = (guide: string) =>
  [
    "You write games in MulmoGameScript, a JSON format played by a fixed engine. The guide below is the whole language: use only what it lists.",
    'Answer with a single JSON object and nothing else: { "game": <the game document>, "levels": [ <level documents> ] }.',
    "Write an original game of the kind asked for, with its own name; one or two small levels that can be won. Use shapes and colours, no `assets`.",
    "",
    guide,
  ].join("\n");

async function generate(client: Anthropic, guide: string, task: Task, repairs: number, out: string): Promise<Result> {
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: task.prompt }];
  const rounds: Round[] = [];
  for (let attempt = 0; attempt <= repairs; attempt++) {
    // Streamed: a whole game is a long answer, and a long answer in one piece runs into timeouts.
    const reply = await client.beta.messages
      .stream({
        model: MODEL,
        max_tokens: 64000,
        output_config: { effort: "high" },
        // A request the model declines is taken up by the fallback the API chooses, inside the same call.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        // The guide is the same for every game and every round: cached after the first request.
        system: [{ type: "text", text: SYSTEM(guide), cache_control: { type: "ephemeral" } }],
        messages,
      })
      .finalMessage();
    const text = reply.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
    const found: Candidate | string =
      reply.stop_reason === "refusal"
        ? "reply: the model declined to answer"
        : reply.stop_reason === "max_tokens"
          ? "reply: the answer was cut off before it ended — write a smaller game"
          : candidateIn(text);
    const verdict: Verdict =
      typeof found === "string" ? { loads: false, levels: 0, played: 0, won: false, passed: false, problems: [found] } : judge(found.game, found.levels);
    rounds.push({
      verdict,
      inputTokens: reply.usage.input_tokens,
      outputTokens: reply.usage.output_tokens,
      cachedTokens: reply.usage.cache_read_input_tokens ?? 0,
      stop: reply.stop_reason,
    });
    mkdirSync(join(out, task.id), { recursive: true });
    writeFileSync(
      join(out, task.id, `attempt-${attempt}.json`),
      typeof found === "string" ? JSON.stringify({ reply: text }, null, 2) : JSON.stringify(found, null, 2),
    );
    console.log(`  ${task.id} attempt ${attempt}: ${verdict.passed ? "passed" : `${verdict.problems.length} problem(s)`}${verdict.won ? ", won" : ""}`);
    if (verdict.passed || reply.stop_reason === "refusal") break;
    // What the model said goes back as it was said, and then what was wrong with it.
    messages.push({ role: "assistant", content: reply.content });
    messages.push({
      role: "user",
      content: `That does not work yet. Problems found by the engine:\n${verdict.problems
        .slice(0, 40)
        .map((problem) => `- ${problem}`)
        .join("\n")}\n\nAnswer with the whole corrected JSON object.`,
    });
  }
  return { id: task.id, rounds, firstPass: rounds[0]!.verdict.passed, passed: rounds.at(-1)!.verdict.passed };
}

/** The numbers the language is tuned against. */
export function summary(results: Result[]): { games: number; firstPass: number; passed: number; meanRounds: number } {
  const passed = results.filter((result) => result.passed);
  return {
    games: results.length,
    firstPass: results.filter((result) => result.firstPass).length,
    passed: passed.length,
    meanRounds: passed.length === 0 ? 0 : passed.reduce((total, result) => total + result.rounds.length, 0) / passed.length,
  };
}

async function main(): Promise<void> {
  const dir = flag("dir");
  if (dir) {
    const folders = readdirSync(join(ROOT, dir))
      .filter((name) => existsSync(join(ROOT, dir, name, "game.json")))
      .sort();
    let failed = 0;
    for (const name of folders) {
      const candidate = fromDisk(join(ROOT, dir, name));
      const verdict = judge(candidate.game, candidate.levels);
      if (!verdict.passed) failed++;
      console.log(`${verdict.passed ? "pass" : "FAIL"}  ${name.padEnd(22)} levels=${verdict.levels} inputs=${verdict.played}${verdict.won ? " won" : ""}`);
      for (const problem of verdict.problems.slice(0, 10)) console.log(`      ${problem}`);
    }
    console.log(`\n${folders.length - failed} of ${folders.length} pass`);
    process.exitCode = failed > 0 ? 1 : 0;
    return;
  }
  if (!has("generate")) {
    console.log("Give --dir <folder> to judge games on disk, or --generate to ask the model (this calls the Claude API).");
    process.exitCode = 2;
    return;
  }
  const only = flag("only");
  const tasks = (readJson(join(ROOT, "eval", "prompts.json")) as Task[]).filter((task) => !only || task.id === only);
  const out = join(ROOT, flag("out") ?? join("eval", "runs", new Date().toISOString().replaceAll(":", "-").slice(0, 19)));
  const repairs = Number(flag("repairs") ?? 2);
  const guide = build()["docs/AUTHORING.md"]!;
  const client = new Anthropic();
  console.log(`${tasks.length} game(s) from ${MODEL}, up to ${repairs} repair round(s) each → ${out}`);
  const results: Result[] = [];
  for (const task of tasks) results.push(await generate(client, guide, task, repairs, out));
  const totals = summary(results);
  writeFileSync(join(out, "report.json"), JSON.stringify({ model: MODEL, repairs, totals, results }, null, 2));
  console.log(
    `\nfirst attempt passed: ${totals.firstPass}/${totals.games}   passed in the end: ${totals.passed}/${totals.games}   rounds when passed: ${totals.meanRounds.toFixed(2)}`,
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
