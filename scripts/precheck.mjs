/**
 * MODULE: scripts/precheck
 * Purpose: CLI for the gallery pre-check: reads an issue body from $ISSUE_BODY (never from argv or
 *          a shell-interpolated string), prints the report, exits 0 either way.
 * Use case: .github/workflows/gallery-precheck.yml.
 */
import { writeFileSync } from 'node:fs';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' });
try {
  const { precheck } = await server.ssrLoadModule('/src/game/precheck.ts');
  const r = await precheck(process.env.ISSUE_BODY ?? '');
  writeFileSync(process.env.REPORT_FILE ?? 'precheck.md', r.report);
  console.log(r.ok ? 'ok' : 'rejected');
} finally {
  await server.close();
}
