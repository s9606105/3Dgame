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
import { t } from '../i18n/i18n';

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
  /** The built-in level (also the fallback on a player-level day when the gallery is unreachable). */
  levelIndex: number;
  /** Saturday: a level from the player gallery instead (see pickGalleryDaily). */
  gallery?: boolean;
}

/**
 * Built-in pool sizes and the day each took effect. A new island joins the daily on a set
 * future day, so a deploy never swaps out the level people are playing today.
 * Append-only: changing an entry rewrites days that already happened.
 */
export const POOLS: readonly { from: number; size: number }[] = [
  { from: 1, size: 55 },
  { from: 3, size: 60 }, // + island 12 (2026-12-05)
];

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
 * Today's challenge: a pure function of the Taipei date, the same for everyone.
 * @param {Date} now
 * @return {Daily}
 * Time: O(pool)
 */
export function dailyFor(now: Date): Daily {
  const local = now.getTime() + TZ_OFFSET_MS;
  const dayStart = Math.max(LAUNCH, Math.floor(local / DAY_MS) * DAY_MS);
  const day = Math.floor((dayStart - LAUNCH) / DAY_MS) + 1;
  // The latest pool already in effect; never one larger than this build knows about.
  const seg = [...POOLS].reverse().find((p) => p.from <= day && p.size <= LEVELS.length) ?? POOLS[0]!;
  const k = day - seg.from;
  const cycle = Math.floor(k / seg.size);
  // The first pool keeps its original seeds (days 1–2 are history); later pools get their own.
  const seed = seg.from === 1 ? cycle : cycle + seg.from * 7919;
  const levelIndex = cycleOrder(seg.size, seed)[k % seg.size]!;
  const saturday = new Date(dayStart).getUTCDay() === 6;
  return { day, date: new Date(dayStart).toISOString().slice(0, 10), levelIndex, ...(saturday ? { gallery: true } : {}) };
}

/** A gallery level as the daily's pool sees it: `n` orders entries the same way for everyone. */
export interface DailyCandidate {
  code: string;
  title: string;
  author: string;
  /** Issue number for player levels; curated (bundled) levels use 0 and keep bundle order. */
  n: number;
  /** Issue creation time (ms); 0 for curated levels. */
  created: number;
}

/**
 * Saturday's player level. Only levels submitted before the day began are eligible, sorted by
 * issue number, so everyone who can reach GitHub gets the same one (a level submitted today
 * waits for a later Saturday). Approving an older submission mid-day can still change the pick
 * for players who load after it: approve on weekdays.
 * @param {DailyCandidate[]} all Curated and live entries.
 * @param {Daily} d
 * @return {DailyCandidate | null}
 * Time: O(n log n)
 */
export function pickGalleryDaily(all: DailyCandidate[], d: Daily): DailyCandidate | null {
  const start = Date.parse(`${d.date}T00:00:00+08:00`);
  const pool = all.filter((c) => c.created < start).sort((a, b) => a.n - b.n);
  if (!pool.length) return null;
  // Walk a per-week shuffle so consecutive Saturdays do not repeat until the pool is used up.
  const week = Math.floor((d.day - 1) / 7);
  const cycle = Math.floor(week / pool.length);
  return pool[cycleOrder(pool.length, cycle + 104729)[week % pool.length]!]!;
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
export function shareText(d: Daily, levelId: string, r: DailyResult, streak: number, playerLevel?: string): string {
  const stars = '★'.repeat(r.stars) + '☆'.repeat(3 - r.stars);
  const [, m, dd] = d.date.split('-');
  return [
    t('回聲島 每日挑戰 #{day}（{m}/{d}）', { day: d.day, m: Number(m), d: Number(dd) }),
    playerLevel ? t('週六玩家關卡「{name}」 ✓', { name: playerLevel }) : t('第 {id} 關 {stars}', { id: levelId, stars }),
    t('回聲 {n} 個 · {s} 秒', { n: r.echoes, s: r.secs.toFixed(1) }) + (streak > 1 ? t(' · 連續 {n} 天', { n: streak }) : ''),
  ].join('\n');
}
