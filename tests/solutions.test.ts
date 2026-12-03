import { beforeAll, describe, expect, it } from 'vitest';
import { LEVELS } from '../src/sim/levels';
import { analyseReplay, decodeReplay } from '../src/sim/replay';
import { Sim, initPhysics } from '../src/sim/sim';
import solutions from '../src/sim/solutions.json';

beforeAll(async () => {
  await initPhysics();
});

describe('built-in solutions', () => {
  it('every level has one', () => {
    for (const l of LEVELS) expect(solutions, l.id).toHaveProperty(l.id);
  });

  // If physics or a level changes, regenerate with `npm run gen:solutions`.
  for (const l of LEVELS) {
    it(`${l.id} ${l.name}: the stored solution still reaches the goal`, async () => {
      const log = await decodeReplay((solutions as Record<string, string>)[l.id]!);
      const sim = new Sim(l);
      const r = analyseReplay(sim, log);
      sim.dispose();
      expect(r.completed).toBe(true);
      expect(r.echoes).toBeLessThanOrEqual(l.maxEchoes);
    });
  }
});
