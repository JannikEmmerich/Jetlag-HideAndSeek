import { defineConfig } from 'vitest/config';
import { RUNS } from './tests/helpers/runs.ts';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts'],
    testTimeout: 20_000 * RUNS,
  },
});
