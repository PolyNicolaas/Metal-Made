import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/src/**/*.test.ts', 'apps/*/src/**/*.test.ts', 'checks/**/*.test.ts'],
    // simulating a whole job takes seconds, and longer on a busy computer
    testTimeout: 180_000,
  },
});
