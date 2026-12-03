import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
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

/**
 * Emits sw.js with the exact list of built files, so a visit precaches everything (including the
 * 3 MB physics WASM) and later visits start instantly and work offline.
 * Why generated, not hand-written: the cache name is a hash of the file list, so every deploy
 * gets a fresh cache and the old one is deleted on activation; no stale-asset bugs.
 */
function serviceWorker(): Plugin {
  return {
    name: 'echo-service-worker',
    apply: 'build',
    generateBundle(_opts, bundle) {
      const files = Object.keys(bundle).filter((f) => f !== 'sw.js' && !f.endsWith('.map') && f !== 'selftest.html' && !f.includes('selftest'));
      const version = createHash('sha256').update(files.sort().join('\n')).digest('hex').slice(0, 12);
      const source = readFileSync(new URL('./src/sw-template.js', import.meta.url), 'utf8')
        .replace('__VERSION__', version)
        .replace('__FILES__', JSON.stringify(['./', 'manifest.webmanifest', 'icon.svg', ...files]));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

// Relative base so the build works under any GitHub Pages sub-path (/3Dgame/).
export default defineConfig({
  base: './',
  plugins: [rapierWasmAsFile(), serviceWorker()],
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
