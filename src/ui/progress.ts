/**
 * MODULE: ui/progress
 * Purpose: Remembers which levels were cleared and the best clear time, per browser.
 * Use case: Progress.load() at boot; record() on level complete; isUnlocked() for the menu.
 *
 * localStorage may be unavailable (private mode, blocked storage): every access is guarded
 * and the game falls back to in-memory progress for the session.
 */

import { LEVELS } from '../sim/levels';
import { fromBase64Url, toBase64Url } from '../sim/replay';

const CODE_VERSION = 1;
const MAX_DECISECONDS = 36000; // 1 hour; anything slower is clamped

const KEY = 'echo-isles:progress:v1';

interface Saved {
  /** Level id → best clear time in seconds. */
  best: Record<string, number>;
}

export class Progress {
  private data: Saved = { best: {} };
  private readonly unlockAll = new URLSearchParams(location.search).has('all');

  static load(): Progress {
    const p = new Progress();
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Saved>;
        if (parsed && typeof parsed.best === 'object' && parsed.best) p.data.best = parsed.best;
      }
    } catch {
      // Corrupt or blocked storage: start fresh.
    }
    return p;
  }

  record(id: string, seconds: number): { improved: boolean; best: number } {
    const prev = this.data.best[id];
    const improved = prev === undefined || seconds < prev;
    if (improved) this.data.best[id] = seconds;
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      // Not persisted; still kept for this session.
    }
    return { improved, best: this.data.best[id]! };
  }

  /** Merges imported times (keeps the faster of each). @return number of levels that changed. */
  merge(best: Record<string, number>): number {
    let n = 0;
    for (const [id, t] of Object.entries(best)) {
      const prev = this.data.best[id];
      if (prev === undefined || t < prev) {
        this.data.best[id] = t;
        n++;
      }
    }
    if (n) {
      try {
        localStorage.setItem(KEY, JSON.stringify(this.data));
      } catch {
        // Session only.
      }
    }
    return n;
  }

  /**
   * Packs progress into a short URL-safe code: version, level count, then one varint per level
   * (best time in tenths of a second + 1; 0 = not cleared), in LEVELS order.
   * Why order is safe: LEVELS is append-only (new islands go at the end), so old codes stay valid.
   * @return {string}
   * Time: O(levels)
   */
  exportCode(): string {
    const out: number[] = [CODE_VERSION, LEVELS.length];
    for (const l of LEVELS) {
      const b = this.data.best[l.id];
      let v = b === undefined ? 0 : Math.min(MAX_DECISECONDS, Math.max(1, Math.round(b * 10))) + 1;
      while (v >= 0x80) {
        out.push((v & 0x7f) | 0x80);
        v >>>= 7;
      }
      out.push(v);
    }
    return toBase64Url(Uint8Array.from(out));
  }

  /**
   * Inverse of exportCode. Untrusted input: bounded length, versioned, every value range-checked.
   * Codes from an older build (fewer levels) still import the levels they cover.
   * @param {string} code
   * @return {Record<string, number>} level id → seconds
   */
  static decode(code: string): Record<string, number> {
    if (code.length > 2000) throw new Error('progress: too long');
    const b = fromBase64Url(code);
    if (b[0] !== CODE_VERSION) throw new Error('progress: version');
    const count = b[1] ?? 0;
    const best: Record<string, number> = {};
    let i = 2;
    for (let k = 0; k < count; k++) {
      let v = 0;
      let shift = 0;
      for (;;) {
        if (i >= b.length || shift > 21) throw new Error('progress: truncated');
        const byte = b[i++]!;
        v |= (byte & 0x7f) << shift;
        if (!(byte & 0x80)) break;
        shift += 7;
      }
      if (v > MAX_DECISECONDS + 1) throw new Error('progress: bad time');
      const id = LEVELS[k]?.id;
      if (id && v > 0) best[id] = (v - 1) / 10;
    }
    return best;
  }

  get clearedCount(): number {
    return LEVELS.filter((l) => this.cleared(l.id)).length;
  }

  best(id: string): number | undefined {
    return this.data.best[id];
  }

  cleared(id: string): boolean {
    return this.data.best[id] !== undefined;
  }

  /** A level is open when it is the first one, or the level before it was cleared. */
  isUnlocked(index: number): boolean {
    if (this.unlockAll || index === 0) return true;
    const prev = LEVELS[index - 1];
    return prev !== undefined && this.cleared(prev.id);
  }

  /** First level not yet cleared (where "continue" should go). */
  firstOpen(): number {
    const i = LEVELS.findIndex((l) => !this.cleared(l.id));
    return i === -1 ? 0 : i;
  }
}
