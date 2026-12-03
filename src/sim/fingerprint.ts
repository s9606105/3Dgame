/**
 * MODULE: sim/fingerprint
 * Purpose: A bit-exact fingerprint of where a replay ends, to compare engines and browsers.
 * Use case: tests/par.test.ts stores one per built-in solution (Node); selftest.html recomputes
 *           them in Chromium, Firefox and WebKit, and CI fails on any difference.
 *
 * Why bits, not rounded numbers: share links only work if every browser reproduces the same
 * doubles. A difference in the last bit today becomes a missed jump a few seconds later.
 */

import type { Vec3 } from './types';

/**
 * @param {Vec3} p Final player position.
 * @param {number} tick Final loop tick.
 * @return {string} hex of the three float64 values plus the tick.
 * Time: O(1)
 */
export function fingerprint(p: Vec3, tick: number): string {
  const v = new DataView(new ArrayBuffer(24));
  v.setFloat64(0, p.x);
  v.setFloat64(8, p.y);
  v.setFloat64(16, p.z);
  let hex = '';
  for (let i = 0; i < 24; i++) hex += v.getUint8(i).toString(16).padStart(2, '0');
  return `${hex}:${tick}`;
}
