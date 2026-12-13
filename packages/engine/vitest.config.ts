import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      // Engine coverage at least 90% (architecture 11).
      thresholds: { lines: 90, functions: 90, branches: 90, statements: 90 },
    },
  },
});
