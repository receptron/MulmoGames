import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // Solving a level is a search; a slow CI runner needs room.
    testTimeout: 120_000,
  },
});
