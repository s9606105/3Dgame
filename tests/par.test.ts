/**
 * Star targets must match the built-in solutions. Regenerate with `npm run gen:solutions`
 * (which runs this file with GEN_PAR=1 to rewrite src/sim/par.json).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { LEVELS } from '../src/sim/levels';
import { analyseReplay, decodeReplay } from '../src/sim/replay';
import { Sim, initPhysics } from '../src/sim/sim';
import solutions from '../src/sim/solutions.json';
import { fingerprint } from '../src/sim/fingerprint';

const OUT = new URL('../src/sim/par.json', import.meta.url);

beforeAll(async () => {
  await initPhysics();
});

describe('star targets', () => {
  it('match what the built-in solutions achieve', async () => {
    const computed: Record<string, { echoes: number; ticks: number; fp: string }> = {};
    for (const l of LEVELS) {
      const sim = new Sim(l);
      const r = analyseReplay(sim, await decodeReplay((solutions as Record<string, string>)[l.id]!));
      const s = sim.snapshot();
      sim.dispose();
      computed[l.id] = { echoes: r.echoes, ticks: r.ticks, fp: fingerprint(s.player, s.tick) };
    }
    if (process.env.GEN_PAR) writeFileSync(OUT, JSON.stringify(computed, null, 1) + '\n');
    expect(JSON.parse(readFileSync(OUT, 'utf8'))).toEqual(computed);
  });
});
