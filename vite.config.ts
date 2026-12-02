import { defineConfig } from 'vitest/config';

// Relative base so the build works under any GitHub Pages sub-path (/3Dgame/).
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2500,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 30000,
  },
});
