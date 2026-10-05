import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';

// Evals call real models, so they are kept out of `pnpm test` and run with `pnpm eval`.
// Only the AI keys are read from .env.local; the database is never touched.
function readAiKeys() {
  if (!existsSync('.env.local')) {
    return {};
  }

  return Object.fromEntries(
    readFileSync('.env.local', 'utf8')
      .split('\n')
      .map((line) => line.match(/^(WENJUAN_AI_[A-Z0-9_]+)=(.*)$/))
      .filter((match): match is RegExpMatchArray => Boolean(match))
      .map((match) => [match[1], match[2].trim().replace(/^["']|["']$/g, '')])
  );
}

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    include: ['evals/**/*.eval.ts'],
    environment: 'node',
    testTimeout: 60 * 60 * 1000,
    env: readAiKeys()
  }
});
