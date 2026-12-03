import { describe, expect, it } from 'vitest';
import { THEMES, chordNote } from '../src/audio/music';
import { ISLAND_NAMES } from '../src/sim/levels';

describe('island music themes', () => {
  it('every island has its own theme', () => {
    expect(THEMES.length).toBeGreaterThanOrEqual(ISLAND_NAMES.length);
    const keys = new Set(THEMES.slice(1).map((t) => `${t.root}|${t.scale.join()}|${t.prog.join()}|${t.bpm}|${t.arp.join()}`));
    expect(keys.size).toBe(THEMES.length - 1);
  });

  it('themes are well-formed', () => {
    for (const t of THEMES) {
      expect(t.scale).toHaveLength(7);
      expect(t.arp).toHaveLength(8);
      expect(t.prog.every((d) => d >= 0 && d < 7)).toBe(true);
      expect(t.arp.every((a) => a >= -1 && a <= 3)).toBe(true);
    }
  });

  it('builds triads in the key: C major, bar on the V chord = G B D', () => {
    const t = { ...THEMES[0]!, root: 60, prog: [4] };
    expect([0, 1, 2, 3].map((k) => chordNote(t, 0, k))).toEqual([67, 71, 74, 79]);
  });
});
