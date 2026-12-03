import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    testTimeout: process.env.GEN_SOLUTIONS ? 60000 : 5000,
    // `npm run gen:solutions` records every bot clear as the level's built-in solution.
    setupFiles: process.env.GEN_SOLUTIONS ? ['tests/setup-solutions.ts'] : [],
  },
});
