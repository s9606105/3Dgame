import { beforeAll, describe, expect, it } from 'vitest';
import { LEVELS } from '../src/sim/levels';
import { Sim, initPhysics } from '../src/sim/sim';
import type { Snapshot } from '../src/sim/types';
import { Bot } from './bot';

beforeAll(async () => {
  await initPhysics();
});

const level = (id: string) => LEVELS.find((l) => l.id === id)!;
const IDLE = { moveX: 0, moveZ: 0, jump: false };
const until = (bot: Bot, f: (s: Snapshot) => boolean, max = 900) => bot.run(max, () => IDLE, f);

describe('Island 10 (finale)', () => {
  it('there are at least 50 levels', () => {
    expect(LEVELS.length).toBeGreaterThanOrEqual(50);
    expect(LEVELS[49]!.id).toBe('10-5'); // append-only: progress codes are positional
  });

  it('10-1 一秒星門: echo lights the gate for you, then holds the door', () => {
    const sim = new Sim(level('10-1'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-4, 4);
    bot.walk(4, 4);
    sim.stopRecording();
    bot.walk(0, -1.6, { tol: 0.2 });
    until(bot, (s) => s.portals[0] === true);
    bot.walk(0, -3, { tol: 0.2, until: (s) => s.player.x > 10 });
    expect(sim.snapshot().player.x).toBeGreaterThan(10);
    until(bot, (s) => s.doors[0]!.open > 0.99);
    bot.walk(20, -5, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('10-1 一秒星門: tapping it yourself, the gate is dark by the time you arrive', () => {
    const sim = new Sim(level('10-1'));
    const bot = new Bot(sim);
    bot.walk(-4, 4);
    bot.walk(0, -3, { tol: 0.2, max: 200 });
    until(bot, () => false, 30);
    expect(sim.snapshot().player.x).toBeLessThan(10);
    sim.dispose();
  });

  it('10-2 碎石風塔: echo crosses the tiles, you tap the timer and fly', () => {
    const sim = new Sim(level('10-2'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-7, 0);
    bot.walk(-17.5, 0, { max: 600 });
    sim.stopRecording();
    bot.walk(-5, 3);
    bot.walk(3, -9.1, { tol: 0.2 });
    until(bot, (s) => s.player.y > 7.2, 300);
    until(bot, (s) => s.doors[0]!.open > 0.99);
    bot.walk(3, -16, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('10-2 碎石風塔: alone the door on top stays shut', () => {
    const sim = new Sim(level('10-2'));
    const bot = new Bot(sim);
    bot.walk(-5, 3);
    bot.walk(3, -9.1, { tol: 0.2 });
    until(bot, (s) => s.player.y > 7.2, 300);
    bot.walk(3, -16, { max: 300 });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });

  it('10-3 停三秒: wait at the belt while the echo taps the timer', () => {
    const sim = new Sim(level('10-3'));
    const bot = new Bot(sim);
    sim.startRecording();
    until(bot, (s) => s.tick > 120);
    bot.walk(3.5, 4);
    bot.walk(-3.5, 4);
    sim.stopRecording();
    bot.walk(0, -5.5);
    until(bot, (s) => s.conveyors[0] === false);
    bot.walk(0, -19);
    until(bot, (s) => s.doors[0]!.open > 0.99);
    bot.walk(0, -24, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('10-3 停三秒: tap and run yourself, the belt restarts under you', () => {
    const sim = new Sim(level('10-3'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-3.5, 4);
    sim.stopRecording();
    bot.walk(3.5, 4);
    bot.walk(0, -5.5);
    bot.walk(0, -19, { max: 400 });
    expect(sim.snapshot().player.z).toBeGreaterThan(-18);
    sim.dispose();
  });

  it('10-4 時間差: fly, then the echo presses the plate, then taps the timer', () => {
    const sim = new Sim(level('10-4'));
    const bot = new Bot(sim);
    sim.startRecording();
    until(bot, (s) => s.tick > 270);
    bot.walk(-4, 3);
    until(bot, (s) => s.tick > 400);
    bot.walk(4, 3);
    sim.stopRecording();
    bot.walk(3, -9.1, { tol: 0.2 });
    until(bot, (s) => s.player.y > 7.2, 300);
    bot.walk(3, -12);
    until(bot, (s) => s.doors[0]!.open > 0.99);
    bot.walk(3, -16.5);
    until(bot, (s) => s.doors[1]!.open > 0.99);
    bot.walk(3, -22, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('10-4 時間差: an echo that taps the timer too early leaves the second door shut', () => {
    const sim = new Sim(level('10-4'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(4, 3);
    until(bot, (s) => s.tick > 270);
    bot.walk(-4, 3);
    sim.stopRecording();
    bot.walk(3, -9.1, { tol: 0.2 });
    until(bot, (s) => s.player.y > 7.2, 300);
    bot.walk(3, -12);
    until(bot, (s) => s.doors[0]!.open > 0.99);
    bot.walk(3, -22, { max: 300 });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });

  it('10-5 回聲之心: switch, tiles, fan and a two-second gate', () => {
    const sim = new Sim(level('10-5'));
    const bot = new Bot(sim);
    // Echo 1: flip the belt off, cross, run the tiles, hold the fan plate.
    sim.startRecording();
    bot.walk(3.5, 4);
    bot.walk(0, 3);
    bot.walk(0, -18.5);
    bot.walk(-5.5, -22);
    bot.walk(-14.5, -22, { max: 600 });
    expect(sim.isRecording).toBe(true);
    sim.stopRecording();
    // Echo 2: cross, wait beside the timer plate, tap it as the player reaches the gate.
    sim.startRecording();
    until(bot, (s) => s.conveyors[0] === false);
    bot.walk(0, -19);
    bot.walk(4.5, -18.2);
    until(bot, (s) => s.tick > 480);
    bot.walk(4.5, -20);
    expect(sim.isRecording).toBe(true);
    sim.stopRecording();
    until(bot, (s) => s.conveyors[0] === false);
    bot.walk(0, -19);
    until(bot, (s) => s.fans[0] === true);
    bot.walk(3, -25.1, { tol: 0.2 });
    until(bot, (s) => s.player.y > 7.2, 300);
    bot.walk(0, -29.5, { tol: 0.2 });
    until(bot, (s) => s.portals[0] === true);
    bot.walk(0, -31, { tol: 0.2, until: (s) => s.player.x > 10 });
    expect(sim.snapshot().player.x).toBeGreaterThan(10);
    bot.walk(25, -23, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('10-5 回聲之心: tapping the gate timer yourself is too slow', () => {
    const sim = new Sim(level('10-5'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(3.5, 4);
    bot.walk(0, 3);
    bot.walk(0, -18.5);
    bot.walk(-5.5, -22);
    bot.walk(-14.5, -22, { max: 600 });
    sim.stopRecording();
    until(bot, (s) => s.conveyors[0] === false);
    bot.walk(0, -19);
    until(bot, (s) => s.fans[0] === true);
    bot.walk(4.5, -20);
    bot.walk(3, -25.1, { tol: 0.2 });
    until(bot, (s) => s.player.y > 7.2, 300);
    bot.walk(0, -31, { tol: 0.2, max: 200 });
    until(bot, () => false, 30);
    expect(sim.snapshot().player.x).toBeLessThan(10);
    sim.dispose();
  });
});
