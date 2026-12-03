import { beforeEach, describe, expect, it } from 'vitest';
import { DailyLog, cycleOrder, dailyFor, shareText } from '../src/game/daily';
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
  });
});
