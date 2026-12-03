import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/**
 * Rapier's "compat" build ships its 3.1 MB WASM as a base64 string inside the JS (4.1 MB of text,
 * 1.6 MB gzipped), which blocks parsing and cannot be cached apart from our code. For production
 * builds we swap that string for a fetch of the very same .wasm file the package also ships
 * (identical bytes, so physics stays bit-for-bit deterministic and old share links still verify).
 * The browser then streams, compiles and caches the WASM in parallel with the JS.
 * Tests and the dev server keep the inline copy: Node has no fetch for local files.
 */
function rapierWasmAsFile(): Plugin {
  return {
    name: 'rapier-wasm-as-file',
    apply: 'build',
    enforce: 'pre',
    transform(code, id) {
      if (!/rapier3d-deterministic-compat[\\/]dist[\\/]rapier\.mjs$/.test(id)) return null;
      const re = /module_or_path:([A-Za-z_$][\w$]*)\.toByteArray\("[A-Za-z0-9+/=]+"\)(?:\.buffer)?/;
      if (!re.test(code)) this.error('rapier-wasm-as-file: inline WASM pattern not found (Rapier upgraded?)');
      return {
        code: `import __rapierWasm from './rapier_wasm3d_bg.wasm?url';\n${code.replace(re, 'module_or_path:fetch(__rapierWasm)')}`,
        map: null,
      };
    },
  };
}

// Relative base so the build works under any GitHub Pages sub-path (/3Dgame/).
export default defineConfig({
  base: './',
  plugins: [rapierWasmAsFile()],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      // selftest.html replays every solution with no renderer (cross-browser determinism check).
      input: { main: 'index.html', selftest: 'selftest.html' },
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: process.env.GEN_SOLUTIONS ? 120000 : 30000,
    // `npm run gen:solutions` records every bot clear as the level's built-in solution.
    setupFiles: process.env.GEN_SOLUTIONS ? ['tests/setup-solutions.ts'] : [],
  },
});
