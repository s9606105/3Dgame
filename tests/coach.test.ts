import { beforeAll, describe, expect, it } from 'vitest';
import { Coach } from '../src/game/coach';
import { LEVELS } from '../src/sim/levels';
import { Sim, initPhysics } from '../src/sim/sim';
import type { InputFrame } from '../src/sim/types';
import { Bot } from './bot';

beforeAll(async () => {
  await initPhysics();
});

const level = (id: string) => LEVELS.find((l) => l.id === id)!;

/** Runs the coach after every tick, like the game does each frame; collects the distinct lines. */
function coached(id: string, touch = false) {
  const sim = new Sim(level(id));
  const coach = new Coach(level(id));
  const lines: string[] = [];
  const see = () => {
    const l = coach.next(sim.snapshot(), touch)!;
    if (lines[lines.length - 1] !== l) lines.push(l);
  };
  const step = sim.step.bind(sim);
  sim.step = (f: InputFrame) => {
    step(f);
    see();
  };
  see();
  return { sim, bot: new Bot(sim), lines, see };
}

describe('first-levels coach', () => {
  it('1-1: plate → record → stay → echo holds the door', () => {
    const { sim, bot, lines, see } = coached('1-1');
    expect(lines[0]).toMatch(/壓力板/);
    bot.walk(-3, 2.5);
    expect(lines.at(-1)).toMatch(/門開了.*按 R/);
    bot.walk(0, 3);
    expect(lines.at(-1)).toMatch(/替身/);
    sim.startRecording();
    see();
    expect(lines.at(-1)).toMatch(/錄製中/);
    bot.walk(-3, 2.5);
    expect(lines.at(-1)).toMatch(/站在這裡別動/);
    bot.finishRecording();
    bot.idle(500);
    expect(lines.at(-1)).toMatch(/守住了/);
    sim.dispose();
  });

  it('1-1: an echo that wandered off the plate is pointed out, with the touch button name', () => {
    const { sim, bot, lines, see } = coached('1-1', true);
    sim.startRecording();
    bot.walk(2, 2);
    sim.stopRecording();
    see();
    bot.idle(300);
    expect(lines.at(-1)).toMatch(/沒有停在壓力板上.*「刪」/);
    sim.dispose();
  });

  it('1-2: an echo far from the wall is called out; one at the wall becomes the step', () => {
    const far = coached('1-2');
    far.sim.startRecording();
    far.bot.walk(0, -3);
    far.sim.stopRecording();
    far.bot.idle(200);
    expect(far.lines.at(-1)).toMatch(/太遠/);
    far.sim.dispose();

    const { sim, bot, lines } = coached('1-2');
    sim.startRecording();
    bot.walk(0, -6.6, { max: 400 });
    expect(lines.at(-1)).toMatch(/別動/);
    bot.finishRecording();
    bot.idle(500);
    expect(lines.at(-1)).toMatch(/跳上它的頭/);
    sim.dispose();
  });

  it('1-3: echo first, then the crate', () => {
    const { sim, bot, lines } = coached('1-3');
    expect(lines[0]).toMatch(/先按 R 錄製/);
    sim.startRecording();
    bot.walk(-4, -2);
    bot.finishRecording();
    bot.idle(500);
    expect(lines.at(-1)).toMatch(/木箱/);
    bot.walk(4, 3.4);
    bot.grab();
    expect(lines.at(-1)).toMatch(/舉著木箱/);
    sim.dispose();
  });

  it('other levels are not coached', () => {
    expect(new Coach(level('2-1')).next(new Sim(level('2-1')).snapshot(), false)).toBeNull();
  });
});
