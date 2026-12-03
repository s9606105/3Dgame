/**
 * MODULE: selftest-main
 * Purpose: Entry of selftest.html: replays every built-in solution in this browser and publishes
 *          the results on window.__selftest (no renderer, so it runs in any headless browser).
 * Use case: scripts/determinism.mjs opens it in Chromium, Firefox and WebKit.
 */

import { fingerprint } from './sim/fingerprint';
import { LEVELS } from './sim/levels';
import par from './sim/par.json';
import { analyseReplay, decodeReplay } from './sim/replay';
import { Sim, initPhysics } from './sim/sim';
import solutions from './sim/solutions.json';

interface Row {
  id: string;
  completed: boolean;
  ticks: number;
  echoes: number;
  fp: string;
  expected: string | undefined;
}

async function run(): Promise<Row[]> {
  await initPhysics();
  const rows: Row[] = [];
  for (const l of LEVELS) {
    const log = await decodeReplay((solutions as Record<string, string>)[l.id]!);
    const sim = new Sim(l);
    const r = analyseReplay(sim, log);
    const s = sim.snapshot();
    sim.dispose();
    rows.push({
      id: l.id,
      completed: r.completed,
      ticks: r.ticks,
      echoes: r.echoes,
      fp: fingerprint(s.player, s.tick),
      expected: (par as Record<string, { fp?: string }>)[l.id]?.fp,
    });
  }
  return rows;
}

const w = window as unknown as { __selftest?: { rows?: Row[]; error?: string } };
run().then(
  (rows) => (w.__selftest = { rows }),
  (err: unknown) => (w.__selftest = { error: String(err) }),
);
