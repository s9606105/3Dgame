/**
 * MODULE: tests/setup-solutions
 * Purpose: While the level tests run, capture every bot run that reaches the goal as a replay,
 *          and keep the shortest one per level as that level's built-in solution.
 * Use case: `npm run gen:solutions` (sets GEN_SOLUTIONS=1, runs test files one at a time).
 *
 * Why piggyback on the tests: each level already has a scripted, verified clear. Recording those
 * runs means the in-game "看解法" button can never show a solution the tests do not prove.
 * Inputs are quantised exactly like live play (InputRecorder.frame), so the stored replay is
 * bit-identical to what the bot played; tests/solutions.test.ts re-verifies every entry.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { afterAll } from 'vitest';
import { InputRecorder, type InputLog, type ReplayAction, encodeReplay } from '../src/sim/replay';
import { Sim } from '../src/sim/sim';
import type { InputFrame } from '../src/sim/types';

const OUT = new URL('../src/sim/solutions.json', import.meta.url);
const best = new Map<string, InputLog>();
const recs = new WeakMap<Sim, InputRecorder>();
let inner = 0; // start/stop call rewind() internally; only direct rewinds are actions

const P = Sim.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
const rec = (sim: Sim): InputRecorder => {
  let r = recs.get(sim);
  if (!r) recs.set(sim, (r = new InputRecorder(sim.level.id)));
  return r;
};
const log = (sim: Sim, a: ReplayAction) => {
  if (inner === 0) rec(sim).action(a);
};

const origStep = P.step!;
P.step = function (this: Sim, ...a: unknown[]) {
  const f = a[0] as InputFrame;
  const r = rec(this);
  inner++; // a fall inside step rewinds on its own; that is not a player action
  let out: unknown;
  try {
    out = origStep.call(this, r.frame(f));
  } finally {
    inner--;
  }
  if (this.status === 'complete' && this.level.id !== 'custom') {
    const l = r.snapshot();
    const prev = best.get(this.level.id);
    if (!prev || l.length < prev.length) best.set(this.level.id, l);
  }
  return out;
};
const wrap = (name: string, action: ReplayAction | null, when: (s: Sim) => boolean) => {
  const orig = P[name]!;
  P[name] = function (this: Sim, ...a: unknown[]) {
    if (action && when(this)) log(this, action);
    inner++;
    try {
      return orig.apply(this, a);
    } finally {
      inner--;
    }
  };
};
wrap('startRecording', 'record', (s) => !s.isRecording);
wrap('stopRecording', 'record', (s) => s.isRecording);
wrap('rewind', 'rewind', () => true);
wrap('deleteLastEcho', 'deleteEcho', () => true);

afterAll(async () => {
  if (best.size === 0) return;
  const all: Record<string, string> = existsSync(OUT) ? (JSON.parse(readFileSync(OUT, 'utf8')) as Record<string, string>) : {};
  for (const [id, l] of best) all[id] = await encodeReplay(l);
  const sorted = Object.fromEntries(Object.entries(all).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true })));
  writeFileSync(OUT, JSON.stringify(sorted, null, 1) + '\n');
});
