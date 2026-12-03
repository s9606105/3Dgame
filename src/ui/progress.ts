/**
 * MODULE: ui/progress
 * Purpose: Remembers which levels were cleared, the best clear time and the fewest echoes, per browser.
 * Use case: Progress.load() at boot; record() on level complete; isUnlocked() for the menu.
 *
 * localStorage may be unavailable (private mode, blocked storage): every access is guarded
 * and the game falls back to in-memory progress for the session.
 */

import { LEVELS } from '../sim/levels';
import { fromBase64Url, toBase64Url } from '../sim/replay';
import { type StarResult, starsFor } from '../sim/stars';

/** v2 adds a fewest-echoes byte per level; v1 codes still import. */
const CODE_VERSION = 2;
const MAX_ECHOES = 9;
const MAX_DECISECONDS = 36000; // 1 hour; anything slower is clamped

const KEY = 'echo-isles:progress:v1';

interface Saved {
  /** Level id → best clear time in seconds. */
  best: Record<string, number>;
  /** Level id → fewest echoes used in any clear (absent in saves from before v1.2). */
  echoes: Record<string, number>;
}

/** What a backup code carries. */
export interface ProgressData {
  best: Record<string, number>;
  echoes: Record<string, number>;
}

export class Progress {
  private data: Saved = { best: {}, echoes: {} };
  private readonly unlockAll = new URLSearchParams(location.search).has('all');

  static load(): Progress {
    const p = new Progress();
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Saved>;
        if (parsed && typeof parsed.best === 'object' && parsed.best) p.data.best = parsed.best;
        if (parsed && typeof parsed.echoes === 'object' && parsed.echoes) p.data.echoes = parsed.echoes;
      }
    } catch {
      // Corrupt or blocked storage: start fresh.
    }
    return p;
  }

  /**
   * Records a clear. Time and echoes improve independently (stars can come from different runs).
   * @return {{ improved: boolean, best: number }} improved = new best time.
   */
  record(id: string, seconds: number, echoes = MAX_ECHOES): { improved: boolean; best: number } {
    const prev = this.data.best[id];
    const improved = prev === undefined || seconds < prev;
    if (improved) this.data.best[id] = seconds;
    const pe = this.data.echoes[id];
    if (pe === undefined || echoes < pe) this.data.echoes[id] = echoes;
    this.save();
    return { improved, best: this.data.best[id]! };
  }

  /** Merges imported progress (keeps the better of each value). @return number of levels that changed. */
  merge(d: ProgressData): number {
    const changed = new Set<string>();
    for (const [id, t] of Object.entries(d.best)) {
      const prev = this.data.best[id];
      if (prev === undefined || t < prev) {
        this.data.best[id] = t;
        changed.add(id);
      }
    }
    for (const [id, e] of Object.entries(d.echoes)) {
      const prev = this.data.echoes[id];
      if (prev === undefined || e < prev) {
        this.data.echoes[id] = e;
        changed.add(id);
      }
    }
    if (changed.size) this.save();
    return changed.size;
  }

  private save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      // Not persisted; still kept for this session.
    }
  }

  /**
   * Packs progress into a short URL-safe code: version, level count, then per level a varint
   * (best time in tenths of a second + 1; 0 = not cleared) and a byte (fewest echoes + 1;
   * 0 = unknown), in LEVELS order.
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
      const e = this.data.echoes[l.id];
      out.push(b === undefined || e === undefined ? 0 : Math.min(MAX_ECHOES, e) + 1);
    }
    return toBase64Url(Uint8Array.from(out));
  }

  /**
   * Inverse of exportCode. Untrusted input: bounded length, versioned, every value range-checked.
   * Codes from an older build (fewer levels) still import the levels they cover.
   * @param {string} code
   * @return {ProgressData}
   */
  static decode(code: string): ProgressData {
    if (code.length > 2000) throw new Error('progress: too long');
    const b = fromBase64Url(code);
    const version = b[0];
    if (version !== 1 && version !== CODE_VERSION) throw new Error('progress: version');
    const count = b[1] ?? 0;
    const best: Record<string, number> = {};
    const echoes: Record<string, number> = {};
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
      let e = 0;
      if (version === CODE_VERSION) {
        if (i >= b.length) throw new Error('progress: truncated');
        e = b[i++]!;
        if (e > MAX_ECHOES + 1) throw new Error('progress: bad echoes');
      }
      const id = LEVELS[k]?.id;
      if (id && v > 0) {
        best[id] = (v - 1) / 10;
        if (e > 0) echoes[id] = e - 1;
      }
    }
    return { best, echoes };
  }

  fewestEchoes(id: string): number | undefined {
    return this.data.echoes[id];
  }

  /** Stars earned on a level (0–3). */
  stars(id: string): StarResult {
    return starsFor(id, this.data.best[id], this.data.echoes[id]);
  }

  get totalStars(): number {
    return LEVELS.reduce((n, l) => n + this.stars(l.id).count, 0);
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
