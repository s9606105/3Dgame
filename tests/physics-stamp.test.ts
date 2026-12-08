/**
 * Guards PHYSICS_VERSION: every built-in solution's final position (par.json `fp`) must match the
 * stamp taken at this version. If physics or a level changed, old replays may no longer verify:
 * bump `version` in src/sim/physics-stamp.json, clear its `fp`, and run `npm run gen:solutions`.
 * New levels are added to the stamp automatically (GEN_PAR=1).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import par from '../src/sim/par.json';

const FILE = new URL('../src/sim/physics-stamp.json', import.meta.url);

describe('physics version stamp', () => {
  it('solutions still end exactly where they did at this physics version', () => {
    const stamp = JSON.parse(readFileSync(FILE, 'utf8')) as { version: number; fp: Record<string, string> };
    const now = par as Record<string, { fp: string }>;
    if (process.env.GEN_PAR) {
      for (const [id, v] of Object.entries(now)) stamp.fp[id] ??= v.fp;
      writeFileSync(FILE, JSON.stringify(stamp, null, 1) + '\n');
    }
    const changed = Object.keys(stamp.fp).filter((id) => now[id] && now[id]!.fp !== stamp.fp[id]);
    expect(changed, `physics changed for ${changed.join(', ')}: bump PHYSICS_VERSION (see physics-version.ts)`).toEqual([]);
  });
});
