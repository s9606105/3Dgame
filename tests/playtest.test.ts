import { beforeEach, describe, expect, it } from 'vitest';
import { PlaytestLog } from '../src/game/playtest';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
});

describe('play-test diary (local only)', () => {
  it('counts visits, restarts, actions, time, clears and abandons', () => {
    let t = 0;
    const log = PlaytestLog.load(() => t);
    log.begin('1-1');
    log.count('1-1', 'rewinds');
    t = 30_000;
    log.begin('1-1'); // same level again, not cleared = a restart
    log.clear('1-1');
    log.begin('1-2');
    t = 90_000;
    log.count('1-2', 'falls');
    log.end(); // left 1-2 unfinished
    const s = log.levels;
    expect(s['1-1']).toMatchObject({ starts: 1, restarts: 1, rewinds: 1, clears: 1, abandons: 0, ms: 30_000 });
    expect(s['1-2']).toMatchObject({ starts: 1, falls: 1, clears: 0, abandons: 1, ms: 60_000 });
    expect(log.stuckest()[0]![0]).toBe('1-2');
  });

  it('survives a reload and ignores tampered storage', () => {
    const log = PlaytestLog.load(() => 0);
    log.begin('3-2');
    log.count('3-2', 'deletes');
    store.set('echo-isles:playtest:v1', JSON.stringify({ ...JSON.parse(store.get('echo-isles:playtest:v1')!), '<x>': { starts: 1 }, '4-1': { starts: -5, falls: 'a', rewinds: 2 } }));
    const back = PlaytestLog.load();
    expect(Object.keys(back.levels).sort()).toEqual(['3-2', '4-1']);
    expect(back.levels['3-2']!.deletes).toBe(1);
    expect(back.levels['4-1']).toMatchObject({ starts: 0, falls: 0, rewinds: 2 });
  });

  it('the report is a table plus raw JSON, and reset wipes it', () => {
    const log = PlaytestLog.load(() => 0);
    log.begin('2-3');
    const r = log.report('v1.4');
    expect(r).toContain('| 2-3 | ✗ |');
    expect(r).toContain('```json');
    log.reset();
    expect(log.empty).toBe(true);
    expect(store.size).toBe(0);
  });
});
