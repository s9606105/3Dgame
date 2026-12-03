import { describe, expect, it } from 'vitest';
import { FrameMonitor } from '../src/core/frame-monitor';

const run = (m: FrameMonitor, fps: number, secs: number) => {
  let hits = 0;
  for (let t = 0; t < secs; t += 1 / fps) if (m.tick(1 / fps)) hits++;
  return hits;
};

describe('FrameMonitor', () => {
  it('never downgrades a smooth 60 fps device', () => {
    expect(run(new FrameMonitor(), 60, 60)).toBe(0);
  });

  it('downgrades after two slow windows, then waits before judging again', () => {
    const m = new FrameMonitor();
    expect(run(m, 25, 4)).toBe(0); // settling period
    expect(run(m, 25, 5.2)).toBe(1);
    expect(run(m, 25, 4)).toBe(0); // settles again after a downgrade
  });

  it('ignores stalls like a tab switch', () => {
    const m = new FrameMonitor();
    run(m, 60, 5);
    for (let i = 0; i < 50; i++) expect(m.tick(0.25)).toBe(false);
  });
});
