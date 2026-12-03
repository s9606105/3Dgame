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
    p.record(LEVELS[0]!.id, 12.34);
    p.record(LEVELS[7]!.id, 301.06);
    p.record(LEVELS[49]!.id, 5000); // clamped to the 1 hour cap
    const code = p.exportCode();
    expect(code.length).toBeLessThan(120);
    const back = Progress.decode(code);
    expect(back).toEqual({ [LEVELS[0]!.id]: 12.3, [LEVELS[7]!.id]: 301.1, [LEVELS[49]!.id]: 3600 });
  });

  it('merge keeps the faster time and reports changes', () => {
    const p = Progress.load();
    p.record('1-1', 10);
    expect(p.merge({ '1-1': 12, '1-2': 8 })).toBe(1);
    expect(p.best('1-1')).toBe(10);
    expect(p.merge({ '1-1': 9 })).toBe(1);
    expect(p.best('1-1')).toBe(9);
  });

  it('rejects junk', () => {
    for (const bad of ['', '!!', 'AgE', 'A'.repeat(3000), 'ATL_____']) expect(() => Progress.decode(bad)).toThrow();
  });
});
