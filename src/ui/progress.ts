/**
 * MODULE: ui/progress
 * Purpose: Remembers which levels were cleared and the best clear time, per browser.
 * Use case: Progress.load() at boot; record() on level complete; isUnlocked() for the menu.
 *
 * localStorage may be unavailable (private mode, blocked storage): every access is guarded
 * and the game falls back to in-memory progress for the session.
 */

import { LEVELS } from '../sim/levels';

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
