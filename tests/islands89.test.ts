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

describe('Island 8 (timer plates)', () => {
  it('a timer plate stays pressed for its timer, then lets go', () => {
    const sim = new Sim(level('8-1'));
    const bot = new Bot(sim);
    bot.walk(-3.5, 4);
    expect(sim.snapshot().plates[0]).toBe(true);
    bot.walk(0, 4);
    const left = sim.snapshot().tick;
    until(bot, (s) => s.plates[0] === false);
    const held = sim.snapshot().tick - left;
    expect(held).toBeGreaterThan(80);
    expect(held).toBeLessThan(130);
    sim.dispose();
  });

  it('8-1 計時板: tapping it yourself, the door closes before you get there', () => {
    const sim = new Sim(level('8-1'));
    const bot = new Bot(sim);
    bot.walk(-3.5, 4);
    bot.walk(0, -6);
    bot.walk(0, -17, { max: 600 });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });

  it('8-1 計時板: the echo taps, you wait at the door', () => {
    const sim = new Sim(level('8-1'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-3.5, 4);
    sim.stopRecording();
    bot.walk(0, -10);
    until(bot, (s) => s.doors[0]!.open > 0.99);
    bot.walk(0, -17, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('8-2 一人兩役: echo taps the timer, then holds the second plate', () => {
    const sim = new Sim(level('8-2'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-4, 4);
    bot.walk(4, -3);
    sim.stopRecording();
    bot.walk(0, -9.5);
    until(bot, (s) => s.doors[0]!.open > 0.99);
    bot.walk(0, -14);
    until(bot, (s) => s.doors[1]!.open > 0.99);
    bot.walk(0, -23, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('8-2 一人兩役: echo only holds the far plate, you cannot tap and run in time', () => {
    const sim = new Sim(level('8-2'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(4, -3);
    sim.stopRecording();
    bot.walk(-4, 4);
    bot.walk(0, -6);
    bot.walk(0, -23, { max: 600 });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });

  it('8-3 計時風扇: echo holds the door plate, you tap the fan plate and fly', () => {
    const sim = new Sim(level('8-3'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(5, 3);
    sim.stopRecording();
    bot.walk(-5, 3);
    bot.walk(3, -9.1, { tol: 0.2 });
    until(bot, (s) => s.player.y > 7.2, 300);
    bot.walk(3, -16, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('8-3 計時風扇: the fan stops once the timer runs out', () => {
    const sim = new Sim(level('8-3'));
    const bot = new Bot(sim);
    bot.walk(-5, 3);
    bot.walk(0, 3);
    expect(sim.snapshot().fans[0]).toBe(true);
    until(bot, (s) => s.tick > 450);
    expect(sim.snapshot().fans[0]).toBe(false);
    sim.dispose();
  });

  it('8-4 三重計時: one echo taps, taps, then holds', () => {
    const sim = new Sim(level('8-4'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-4, 4);
    bot.walk(4, 4);
    bot.walk(4, -3);
    sim.stopRecording();
    bot.walk(0, -9);
    until(bot, (s) => s.doors[0]!.open > 0.99);
    bot.walk(0, -15);
    until(bot, (s) => s.doors[1]!.open > 0.99);
    bot.walk(0, -21);
    until(bot, (s) => s.doors[2]!.open > 0.99);
    bot.walk(0, -29, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('8-4 三重計時: echo only holds the last plate, the first door beats you', () => {
    const sim = new Sim(level('8-4'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(4, -3);
    sim.stopRecording();
    bot.walk(-4, 4);
    bot.walk(0, -6);
    bot.walk(0, -12, { max: 300 });
    expect(sim.snapshot().player.z).toBeGreaterThan(-10.2);
    sim.dispose();
  });

  it('8-5 時鐘塔頂: two echoes hold the door plates, you tap and fly', () => {
    const sim = new Sim(level('8-5'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(5, 3);
    sim.stopRecording();
    sim.startRecording();
    bot.walk(-5, -4);
    sim.stopRecording();
    bot.walk(-5, 3);
    bot.walk(3, -9.1, { tol: 0.2 });
    until(bot, (s) => s.player.y > 7.2, 300);
    until(bot, (s) => s.doors[0]!.open > 0.99);
    bot.walk(3, -16, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('8-5 時鐘塔頂: one door plate empty, the door stays shut', () => {
    const sim = new Sim(level('8-5'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(5, 3);
    sim.stopRecording();
    bot.walk(-5, 3);
    bot.walk(3, -9.1, { tol: 0.2 });
    until(bot, (s) => s.player.y > 7.2, 300);
    bot.walk(3, -16, { max: 400 });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });
});

describe('Island 9 (mixed)', () => {
  it('9-1 迂迴: echo runs the tiles to the plate, you stop the belt', () => {
    const sim = new Sim(level('9-1'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(0, -6);
    bot.walk(0, -19, { max: 600 });
    sim.stopRecording();
    bot.walk(-3, 4);
    expect(sim.snapshot().conveyors[0]).toBe(false);
    bot.walk(4.5, 2);
    bot.walk(14, 2);
    until(bot, (s) => s.doors[0]!.open > 0.99);
    bot.walk(20, 0, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('9-1 迂迴: the running belt throws you back', () => {
    const sim = new Sim(level('9-1'));
    const bot = new Bot(sim);
    bot.walk(4.5, 2);
    bot.walk(14, 2, { max: 300 });
    expect(sim.snapshot().player.x).toBeLessThan(10);
    sim.dispose();
  });

  it('9-2 塔頂星門: one echo on the fan plate, one across the tiles', () => {
    const sim = new Sim(level('9-2'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-5, 3);
    sim.stopRecording();
    sim.startRecording();
    bot.walk(-7, 0);
    bot.walk(-17.5, 0, { max: 600 });
    sim.stopRecording();
    bot.walk(3, -9.1, { tol: 0.2 });
    until(bot, (s) => s.player.y > 7.2, 300);
    until(bot, (s) => s.portals[0] === true);
    bot.walk(0, -15, { tol: 0.2, until: (s) => s.player.x > 10 });
    bot.walk(25, -3, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('9-3 反向的風: fly first, then the echo steps on the plate', () => {
    const sim = new Sim(level('9-3'));
    const bot = new Bot(sim);
    sim.startRecording();
    until(bot, (s) => s.tick > 270);
    bot.walk(-4, 3);
    sim.stopRecording();
    bot.walk(3, -9.1, { tol: 0.2 });
    until(bot, (s) => s.player.y > 7.2, 300);
    bot.walk(3, -12);
    until(bot, (s) => s.doors[0]!.open > 0.99);
    bot.walk(3, -17, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('9-3 反向的風: an echo on the plate from the start kills the fan', () => {
    const sim = new Sim(level('9-3'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-4, 3);
    sim.stopRecording();
    bot.walk(3, -9.1, { tol: 0.2 });
    until(bot, (s) => s.player.y > 2, 200);
    expect(sim.snapshot().player.y).toBeLessThan(1);
    sim.dispose();
  });

  it('9-4 三人行: bridge, gate and door each need someone', () => {
    const sim = new Sim(level('9-4'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(0, 9);
    sim.stopRecording();
    sim.startRecording();
    bot.walk(-0.8, -7.6, { tol: 0.3 });
    until(bot, (s) => s.platforms[0]!.z < -14.3);
    bot.walk(0, -17);
    bot.walk(3, -20);
    expect(sim.isRecording).toBe(true);
    sim.stopRecording();
    sim.startRecording();
    bot.walk(-3.5, 5);
    sim.stopRecording();
    bot.walk(0, -5.5);
    until(bot, (s) => s.platforms[0]!.z > -7.7 && s.tick > 400, 1500);
    bot.walk(0, -7.6, { tol: 0.3 });
    until(bot, (s) => s.platforms[0]!.z < -14.3);
    bot.walk(0, -17);
    bot.walk(-3, -21, { tol: 0.2, until: (s) => s.player.x > 10 });
    bot.walk(20, -24);
    until(bot, (s) => s.doors[0]!.open > 0.99);
    bot.walk(20, -31, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('9-4 三人行: without the door echo you reach the gate but not the goal', () => {
    const sim = new Sim(level('9-4'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(0, 9);
    sim.stopRecording();
    sim.startRecording();
    bot.walk(-0.8, -7.6, { tol: 0.3 });
    until(bot, (s) => s.platforms[0]!.z < -14.3);
    bot.walk(0, -17);
    bot.walk(3, -20);
    sim.stopRecording();
    bot.walk(0, -5.5);
    until(bot, (s) => s.platforms[0]!.z > -7.7 && s.tick > 400, 1500);
    bot.walk(0, -7.6, { tol: 0.3 });
    until(bot, (s) => s.platforms[0]!.z < -14.3);
    bot.walk(0, -17);
    bot.walk(-3, -21, { tol: 0.2, until: (s) => s.player.x > 10 });
    expect(sim.snapshot().player.x).toBeGreaterThan(10);
    bot.walk(20, -31, { max: 400 });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });

  it('9-5 交會: one echo stops the belt, one runs the tiles to the fan plate', () => {
    const sim = new Sim(level('9-5'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(3.5, 4);
    sim.stopRecording();
    sim.startRecording();
    until(bot, (s) => s.conveyors[0] === false);
    bot.walk(0, -18.5);
    bot.walk(-5.5, -22);
    bot.walk(-14.5, -22, { max: 600 });
    expect(sim.isRecording).toBe(true);
    expect(sim.snapshot().fans[0]).toBe(true);
    sim.stopRecording();
    until(bot, (s) => s.conveyors[0] === false);
    bot.walk(0, -19);
    until(bot, (s) => s.fans[0] === true);
    bot.walk(3, -25.1, { tol: 0.2 });
    until(bot, (s) => s.player.y > 7.2, 300);
    bot.walk(3, -30, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('9-5 交會: the tiles are gone once crossed, so you cannot fetch the plate yourself', () => {
    const sim = new Sim(level('9-5'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(3.5, 4);
    sim.stopRecording();
    until(bot, (s) => s.conveyors[0] === false);
    bot.walk(0, -18.5);
    bot.walk(-5.5, -22);
    bot.walk(-14.5, -22, { max: 600 });
    expect(sim.snapshot().fans[0]).toBe(true);
    const epoch = sim.epoch;
    bot.walk(-5.5, -22, { max: 400 });
    until(bot, () => sim.epoch > epoch, 120);
    expect(sim.epoch).toBeGreaterThan(epoch);
    sim.dispose();
  });

  it('9-2 塔頂星門: with only the fan echo, the gate on top stays dark', () => {
    const sim = new Sim(level('9-2'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-5, 3);
    sim.stopRecording();
    bot.walk(3, -9.1, { tol: 0.2 });
    until(bot, (s) => s.player.y > 7.2, 300);
    bot.walk(0, -15, { tol: 0.2, max: 300 });
    expect(sim.snapshot().player.x).toBeLessThan(10);
    sim.dispose();
  });
});
