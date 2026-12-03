import { beforeEach, describe, expect, it } from 'vitest';
import { DailyLog, POOLS, cycleOrder, dailyFor, pickGalleryDaily, shareText } from '../src/game/daily';
import { LEVELS } from '../src/sim/levels';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  };
});

describe('daily challenge', () => {
  it('day 1 is 2026-12-03 in Taipei, and the day turns at Taipei midnight', () => {
    expect(dailyFor(new Date('2026-12-03T00:00:00+08:00'))).toMatchObject({ day: 1, date: '2026-12-03' });
    expect(dailyFor(new Date('2026-12-03T23:59:59+08:00')).day).toBe(1);
    expect(dailyFor(new Date('2026-12-04T00:00:00+08:00'))).toMatchObject({ day: 2, date: '2026-12-04' });
    // 20:00 UTC on the 3rd is already the 4th in Taipei.
    expect(dailyFor(new Date('2026-12-03T20:00:00Z')).day).toBe(2);
  });

  it('is the same for everyone and a valid level', () => {
    const a = dailyFor(new Date('2027-01-15T10:00:00+08:00'));
    const b = dailyFor(new Date('2027-01-15T22:00:00+08:00'));
    expect(a).toEqual(b);
    expect(LEVELS[a.levelIndex]).toBeDefined();
  });

  it('days already played never change when the pool grows', () => {
    // Recorded before island 12 joined: day 1 and 2 must stay exactly these levels.
    expect(dailyFor(new Date('2026-12-03T12:00:00+08:00')).levelIndex).toBe(cycleOrder(55, 0)[0]);
    expect(dailyFor(new Date('2026-12-04T12:00:00+08:00')).levelIndex).toBe(cycleOrder(55, 0)[1]);
    for (let i = 1; i < POOLS.length; i++) expect(POOLS[i]!.from).toBeGreaterThan(POOLS[i - 1]!.from);
    expect(POOLS[POOLS.length - 1]!.size).toBe(LEVELS.length);
  });

  it('a new pool visits all its levels once per cycle', () => {
    const last = POOLS[POOLS.length - 1]!;
    const seen = new Set<number>();
    for (let k = 0; k < last.size; k++) seen.add(dailyFor(new Date(Date.UTC(2026, 11, 3 + last.from - 1 + k, 4))).levelIndex);
    expect(seen.size).toBe(last.size);
  });

  it('Saturdays are player-level days', () => {
    expect(dailyFor(new Date('2026-12-05T12:00:00+08:00')).gallery).toBe(true); // a Saturday
    expect(dailyFor(new Date('2026-12-06T12:00:00+08:00')).gallery).toBeUndefined();
  });

  it('a Saturday pick ignores levels submitted that day and does not depend on list order', () => {
    const d = dailyFor(new Date('2026-12-12T12:00:00+08:00'));
    const c = (n: number, created: number) => ({ code: `c${n}`, title: `t${n}`, author: 'a', n, created });
    const before = [c(0, 0), c(4, Date.parse('2026-12-10T00:00:00Z')), c(9, Date.parse('2026-12-11T10:00:00Z'))];
    const today = c(12, Date.parse('2026-12-12T09:00:00+08:00'));
    const pick = pickGalleryDaily([...before, today], d);
    expect(pick).not.toBeNull();
    expect(pick!.n).not.toBe(12);
    expect(pickGalleryDaily([today, ...before].reverse(), d)).toEqual(pick);
    expect(pickGalleryDaily([today], d)).toBeNull();
  });

  it('a cycle visits every level once before repeating', () => {
    const order = cycleOrder(55, 3);
    expect([...order].sort((x, y) => x - y)).toEqual(Array.from({ length: 55 }, (_, i) => i));
    expect(cycleOrder(55, 3)).toEqual(order);
    expect(cycleOrder(55, 4)).not.toEqual(order);
  });

  it('keeps the best run of the day and counts the streak', () => {
    const log = DailyLog.load();
    expect(log.record(5, { secs: 30, echoes: 2, stars: 1 })).toBe(true);
    expect(log.record(5, { secs: 40, echoes: 1, stars: 2 })).toBe(true);
    expect(log.record(5, { secs: 20, echoes: 2, stars: 1 })).toBe(false);
    log.record(4, { secs: 30, echoes: 2, stars: 1 });
    log.record(2, { secs: 30, echoes: 2, stars: 1 });
    expect(log.streak(5)).toBe(2);
    expect(log.streak(6)).toBe(2); // today not played yet: streak still alive
    expect(log.streak(7)).toBe(0);
    expect(DailyLog.load().get(5)?.stars).toBe(2);
  });

  it('share text has no spoilers', () => {
    const t = shareText({ day: 12, date: '2026-12-14', levelIndex: 0 }, '3-4', { secs: 41.26, echoes: 2, stars: 2 }, 3);
    expect(t).toBe('回聲島 每日挑戰 #12（12/14）\n第 3-4 關 ★★☆\n回聲 2 個 · 41.3 秒 · 連續 3 天');
    expect(shareText({ day: 10, date: '2026-12-12', levelIndex: 0, gallery: true }, 'custom', { secs: 20, echoes: 1, stars: 1 }, 1, '小橋')).toContain('週六玩家關卡「小橋」');
  });
});
