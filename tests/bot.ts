/**
 * MODULE: tests/bot
 * Purpose: A tiny scripted player that drives the Sim headlessly.
 * Use case: Prove each level is solvable (and that the intended shortcut is not).
 */

import { Sim } from '../src/sim/sim';
import type { InputFrame, Snapshot } from '../src/sim/types';

export interface WalkOpts {
  /** Stop when within this horizontal distance (m). */
  tol?: number;
  /** Give up after this many ticks. */
  max?: number;
  /** Hold jump on ticks where this returns true. */
  jump?: (s: Snapshot) => boolean;
  /** Stop early when this returns true. */
  until?: (s: Snapshot) => boolean;
}

export class Bot {
  ticks = 0;
  constructor(readonly sim: Sim) {}

  get snap(): Snapshot {
    return this.sim.snapshot();
  }

  /**
   * Steps the sim with a computed input until a condition or tick budget.
   * @param {number} max Tick budget.
   * @param {(s: Snapshot) => InputFrame} input
   * @param {(s: Snapshot) => boolean} [until]
   * @return {boolean} true if `until` was met (or no `until` given).
   */
  run(max: number, input: (s: Snapshot) => InputFrame, until?: (s: Snapshot) => boolean): boolean {
    for (let i = 0; i < max; i++) {
      const s = this.snap;
      if (until?.(s)) return true;
      if (s.status === 'complete') return until === undefined;
      this.sim.step(input(s));
      this.ticks++;
    }
    return until === undefined || until(this.snap);
  }

  /** Stand still for n ticks. */
  idle(n: number): void {
    this.run(n, () => ({ moveX: 0, moveZ: 0, jump: false }));
  }

  /** Walk straight toward (x, z). */
  walk(x: number, z: number, o: WalkOpts = {}): boolean {
    const tol = o.tol ?? 0.25;
    return this.run(
      o.max ?? 900,
      (s) => {
        const dx = x - s.player.x;
        const dz = z - s.player.z;
        const d = Math.hypot(dx, dz);
        // Slow down on arrival so we do not overshoot onto edges.
        const k = Math.min(1, d / 0.8);
        return { moveX: (dx / d) * k, moveZ: (dz / d) * k, jump: o.jump?.(s) ?? false };
      },
      (s) => (o.until?.(s) ?? false) || Math.hypot(x - s.player.x, z - s.player.z) < tol,
    );
  }

  /**
   * Returns a jump predicate that presses jump whenever grounded and `when` holds,
   * then keeps it held for a full-height jump.
   */
  static fullJumps(when: (s: Snapshot) => boolean): (s: Snapshot) => boolean {
    let hold = 0;
    let rest = 0;
    return (s) => {
      if (hold > 0) {
        hold--;
        if (hold === 0) rest = 2;
        return true;
      }
      if (rest > 0) {
        rest--;
        return false;
      }
      if (s.player.grounded && when(s)) {
        hold = 30;
        return true;
      }
      return false;
    };
  }

  /** Presses and releases the grab button (pick up / set down). */
  grab(): void {
    this.run(1, () => ({ moveX: 0, moveZ: 0, jump: false, grab: true }));
    this.run(1, () => ({ moveX: 0, moveZ: 0, jump: false, grab: false }));
  }

  /** Idle until the active recording finishes on its own. */
  finishRecording(): void {
    this.run(2000, () => ({ moveX: 0, moveZ: 0, jump: false }), () => !this.sim.isRecording);
  }
}
