/**
 * MODULE: game/daily
 * Purpose: The daily challenge: one built-in level per day, the same for everyone, plus a local
 *          record of daily results and the streak.
 * Use case: dailyFor(new Date()) → { day, date, levelIndex }; DailyLog for results and streaks.
 *
 * Why no server: the level is a pure function of the date in Asia/Taipei, so every player gets
 * the same one without asking anyone. Results stay in this browser; sharing is a text + link.
 */

import { LEVELS } from '../sim/levels';

/** Day #1. */
const LAUNCH = Date.UTC(2026, 11, 3);
const DAY_MS = 86_400_000;
const TZ_OFFSET_MS = 8 * 3_600_000; // Asia/Taipei has no DST
const KEY = 'echo-isles:daily:v1';

export interface Daily {
  /** 1-based day number since launch. */
  day: number;
  /** YYYY-MM-DD in Asia/Taipei. */
  date: string;
  levelIndex: number;
}

/**
 * Deterministic shuffle (mulberry32-seeded Fisher–Yates), so the order looks random but is the
 * same for everyone, and every level appears once per cycle before any repeats.
 * @param {number} n Number of levels.
 * @param {number} seed Cycle number.
 * @return {number[]}
 * Time: O(n) / Space: O(n)
 */
export function cycleOrder(n: number, seed: number): number[] {
  let a = (seed * 0x9e3779b1 + 0x6d2b79f5) >>> 0;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}

/**
 * Today's challenge. Adding islands changes the pool and so reshuffles future days; past days
 * are never replayed, so that is harmless.
 * @param {Date} now
 * @param {number} [pool] Levels to draw from (defaults to all).
 * @return {Daily}
 */
export function dailyFor(now: Date, pool = LEVELS.length): Daily {
  const local = now.getTime() + TZ_OFFSET_MS;
  const dayStart = Math.floor(local / DAY_MS) * DAY_MS;
  const day = Math.max(1, Math.floor((dayStart - LAUNCH) / DAY_MS) + 1);
  const cycle = Math.floor((day - 1) / pool);
  const levelIndex = cycleOrder(pool, cycle)[(day - 1) % pool]!;
  return { day, date: new Date(dayStart).toISOString().slice(0, 10), levelIndex };
}

export interface DailyResult {
  secs: number;
  echoes: number;
  stars: number;
}

/** Results per day number, kept in this browser. */
export class DailyLog {
  private data: Record<string, DailyResult> = {};

  static load(): DailyLog {
    const d = new DailyLog();
    try {
      const raw = localStorage.getItem(KEY);
      const parsed = raw ? (JSON.parse(raw) as unknown) : null;
      if (parsed && typeof parsed === 'object') d.data = parsed as Record<string, DailyResult>;
    } catch {
      // Blocked or corrupt storage: results last for this session only.
    }
    return d;
  }

  get(day: number): DailyResult | undefined {
    return this.data[day];
  }

  /** Keeps the better run of the day (more stars, then faster). @return true if improved. */
  record(day: number, r: DailyResult): boolean {
    const prev = this.data[day];
    const better = !prev || r.stars > prev.stars || (r.stars === prev.stars && r.secs < prev.secs);
    if (better) {
      this.data[day] = r;
      try {
        localStorage.setItem(KEY, JSON.stringify(this.data));
      } catch {
        // Session only.
      }
    }
    return better;
  }

  /**
   * Consecutive days cleared, ending today (or yesterday, so the streak is not shown as broken
   * before today's attempt).
   * @param {number} today Day number.
   * @return {number}
   * Time: O(streak)
   */
  streak(today: number): number {
    let d = this.data[today] ? today : today - 1;
    let n = 0;
    while (d >= 1 && this.data[d]) {
      n++;
      d--;
    }
    return n;
  }
}

/**
 * The text people paste into a chat, Wordle style: no spoilers, just the result.
 * @return {string}
 */
export function shareText(d: Daily, levelId: string, r: DailyResult, streak: number): string {
  const stars = '★'.repeat(r.stars) + '☆'.repeat(3 - r.stars);
  const [, m, dd] = d.date.split('-');
  return [
    `回聲島 每日挑戰 #${d.day}（${Number(m)}/${Number(dd)}）`,
    `第 ${levelId} 關 ${stars}`,
    `回聲 ${r.echoes} 個 · ${r.secs.toFixed(1)} 秒${streak > 1 ? ` · 連續 ${streak} 天` : ''}`,
  ].join('\n');
}
