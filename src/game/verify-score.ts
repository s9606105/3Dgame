/**
 * MODULE: game/verify-score
 * Purpose: Server-side (GitHub Actions) verification of a leaderboard submission: re-run the
 *          replay on a fresh sim and report what really happened.
 * Use case: scripts/leaderboard.mjs → verifyScore(issueBody).
 *
 * Why this is cheat-proof: the replay is only inputs; the time, echo count and the fact that the
 * goal was reached all come from running the same deterministic sim the game uses (CI checks it
 * is bit-identical in Node, Chromium, Firefox and WebKit). A forged time cannot survive a re-run.
 * Cost is bounded by decodeReplay's limits (≤ 20 min of input).
 */

import { analyseReplay, decodeReplay, levelOf } from '../sim/replay';
import { Sim, initPhysics } from '../sim/sim';
import { PHYSICS_VERSION } from '../sim/physics-version';

export type Verified = { ok: true; levelId: string; levelName: string; ticks: number; echoes: number; pv: number } | { ok: false; reason: string };

const CODE_RE = /#r=([A-Za-z0-9_-]{8,200000})/;

/**
 * @param {string} body Issue body (untrusted).
 * @return {Promise<Verified>}
 */
export async function verifyScore(body: string): Promise<Verified> {
  const m = CODE_RE.exec(body);
  if (!m) return { ok: false, reason: '找不到重播連結（#r=…）' };
  try {
    const log = await decodeReplay(m[1]!);
    const { def, index } = levelOf(log);
    if (index < 0) return { ok: false, reason: '不認得這段重播的關卡' };
    await initPhysics();
    const sim = new Sim(def);
    try {
      const r = analyseReplay(sim, log);
      if (!r.completed) return { ok: false, reason: '重跑之後沒有抵達終點' };
      return { ok: true, levelId: def.id, levelName: def.name, ticks: r.ticks, echoes: r.echoes, pv: PHYSICS_VERSION };
    } finally {
      sim.dispose();
    }
  } catch {
    return { ok: false, reason: '重播連結無法解讀（可能被截斷或修改過）' };
  }
}
