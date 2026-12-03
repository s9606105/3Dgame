import { beforeEach, describe, expect, it } from 'vitest';
import { LEVELS } from '../src/sim/levels';

// Progress touches location/localStorage at construction; give it minimal stand-ins.
const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as Record<string, unknown>).location = { search: '' };
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  };
});

describe('progress backup code', async () => {
  const { Progress } = await import('../src/ui/progress');

  it('round-trips cleared levels and times to 0.1 s', () => {
    const p = Progress.load();
    p.record(LEVELS[0]!.id, 12.34, 1);
    p.record(LEVELS[7]!.id, 301.06, 0);
    p.record(LEVELS[49]!.id, 5000, 3); // clamped to the 1 hour cap
    const code = p.exportCode();
    expect(code.length).toBeLessThan(LEVELS.length * 3); // short enough to paste anywhere; grows with the level count
    const back = Progress.decode(code);
    expect(back.best).toEqual({ [LEVELS[0]!.id]: 12.3, [LEVELS[7]!.id]: 301.1, [LEVELS[49]!.id]: 3600 });
    expect(back.echoes).toEqual({ [LEVELS[0]!.id]: 1, [LEVELS[7]!.id]: 0, [LEVELS[49]!.id]: 3 });
  });

  it('still imports v1 codes (times only, from before stars)', () => {
    // v1, 2 levels: 1-1 at 12.3 s (124 = 0x7c), 1-2 not cleared.
    const v1 = btoa(String.fromCharCode(1, 2, 124, 0)).replace(/=+$/, '');
    expect(Progress.decode(v1)).toEqual({ best: { '1-1': 12.3 }, echoes: {} });
  });

  it('stars: clear, fewest echoes and target time count separately', async () => {
    const { targetsFor } = await import('../src/sim/stars');
    const t = targetsFor('1-1')!;
    const p = Progress.load();
    expect(p.stars('1-1').count).toBe(0);
    p.record('1-1', t.seconds + 30, t.echoes + 1);
    expect(p.stars('1-1')).toMatchObject({ cleared: true, echoStar: false, timeStar: false, count: 1 });
    p.record('1-1', t.seconds + 30, t.echoes);
    expect(p.stars('1-1').count).toBe(2);
    p.record('1-1', t.seconds, t.echoes + 1); // a fast but echo-heavy run keeps the echo star
    expect(p.stars('1-1').count).toBe(3);
  });

  it('merge keeps the faster time and reports changes', () => {
    const p = Progress.load();
    p.record('1-1', 10);
    expect(p.merge({ best: { '1-1': 12, '1-2': 8 }, echoes: {} })).toBe(1);
    expect(p.best('1-1')).toBe(10);
    expect(p.merge({ best: { '1-1': 9 }, echoes: { '1-1': 0 } })).toBe(1);
    expect(p.fewestEchoes('1-1')).toBe(0);
    expect(p.best('1-1')).toBe(9);
  });

  it('rejects junk', () => {
    for (const bad of ['', '!!', 'AgE', 'A'.repeat(3000), 'ATL_____']) expect(() => Progress.decode(bad)).toThrow();
  });
});
