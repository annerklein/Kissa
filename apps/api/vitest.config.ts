import { defineConfig } from 'vitest/config';
import { resolve } from 'path';

export default defineConfig({
  resolve: {
    alias: {
      '@': resolve(__dirname, './src'),
    },
  },
  test: {
    globals: true,
    testTimeout: 30000,
    hookTimeout: 30000,
    include: ['src/**/*.test.ts'],
    sequence: {
      concurrent: false,
    },
    // These are integration tests that all share a single SQLite file and a
    // single Fastify app. Vitest runs test *files* in parallel workers by
    // default, which makes suites race each other's data (e.g. the grinder
    // suite renaming the grinder while the onboarding suite asserts on it).
    // Run one file at a time so results are deterministic.
    fileParallelism: false,
  },
});
