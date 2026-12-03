/**
 * MODULE: scripts/determinism
 * Purpose: Proves share links replay identically everywhere: opens selftest.html in each browser,
 *          replays all built-in solutions and compares the final position bit-for-bit with the
 *          Node fingerprints in src/sim/par.json.
 * Use case: `npm run build && BROWSERS=chromium,firefox,webkit node scripts/determinism.mjs` (CI).
 */
import { preview } from 'vite';
import * as pw from 'playwright';

const names = (process.env.BROWSERS ?? 'chromium').split(',').map((s) => s.trim()).filter(Boolean);
const server = await preview({ preview: { port: 4319, strictPort: true }, logLevel: 'error' });
const failures = [];
try {
  for (const name of names) {
    const browser = await pw[name].launch();
    try {
      const page = await browser.newPage();
      page.on('pageerror', (e) => failures.push(`${name}: pageerror ${e.message}`));
      await page.goto('http://localhost:4319/selftest.html');
      await page.waitForFunction(() => window.__selftest, null, { timeout: 300000 });
      const res = await page.evaluate(() => window.__selftest);
      if (res.error) {
        failures.push(`${name}: ${res.error}`);
        continue;
      }
      let bad = 0;
      for (const r of res.rows) {
        if (!r.completed || r.fp !== r.expected) {
          bad++;
          failures.push(`${name} ${r.id}: completed=${r.completed} fp=${r.fp} expected=${r.expected}`);
        }
      }
      console.log(`${name}: ${res.rows.length - bad}/${res.rows.length} solutions bit-identical to Node`);
    } finally {
      await browser.close();
    }
  }
} finally {
  await new Promise((r) => server.httpServer.close(r));
}
if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}
