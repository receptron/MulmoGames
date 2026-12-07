import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";
import prettier from "eslint-config-prettier";

// A warning does not fail CI, so every warn-level rule a preset ships is raised to an error.
const raise = (entry) => {
  const severity = Array.isArray(entry) ? entry[0] : entry;
  if (severity !== 1 && severity !== "warn") return entry;
  return Array.isArray(entry) ? ["error", ...entry.slice(1)] : "error";
};
const enforced = (config) =>
  config.rules ? { ...config, rules: Object.fromEntries(Object.entries(config.rules).map(([id, entry]) => [id, raise(entry)])) } : config;

export default [
  {
    ignores: [
      "node_modules/",
      "dist/",
      "out/",
      "playground/dist/",
      "featured/dist/",
      "playwright-report/",
      "test-results/",
      ".wrangler/",
      "featured/.wrangler/",
    ],
  },
  { linterOptions: { reportUnusedDisableDirectives: "error" } },
  enforced(js.configs.recommended),
  ...tseslint.configs.strict.map(enforced),
  { languageOptions: { globals: { ...globals.node, ...globals.browser } } },
  {
    // Non-null assertions are how this code answers noUncheckedIndexedAccess where an index is
    // known to be in range (a loop bound, a key just checked).
    files: ["**/*.ts"],
    rules: { "@typescript-eslint/no-non-null-assertion": "off" },
  },
  {
    // The simulation must give the same state on every machine: no clock and no randomness of
    // its own. Randomness comes from the seeded generator in the state (randomInt in types.ts).
    // The renderer and the browser shell are presentation and may use the clock.
    files: ["src/**/*.ts"],
    ignores: ["src/render/**", "src/player.ts", "src/audio.ts", "src/audio-worker.ts", "src/speech.ts", "src/speech-worker.ts"],
    rules: {
      "no-restricted-properties": [
        "error",
        { object: "Math", property: "random", message: "Use randomInt(state, n): the simulation must be deterministic." },
        { object: "Date", property: "now", message: "The simulation has no clock: it must be deterministic." },
        { object: "performance", property: "now", message: "The simulation has no clock: it must be deterministic." },
      ],
      "no-restricted-globals": [
        "error",
        { name: "window", message: "The engine runs without a browser. DOM code belongs in src/render or src/player.ts." },
        { name: "document", message: "The engine runs without a browser. DOM code belongs in src/render or src/player.ts." },
      ],
    },
  },
  {
    // Tests build deliberately broken documents and reach into loosely typed state.
    files: ["tests/**/*.ts", "e2e/**/*.ts"],
    rules: { "@typescript-eslint/no-explicit-any": "off" },
  },
  prettier,
];
