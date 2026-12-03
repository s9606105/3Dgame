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

describe('Island 4 (portals)', () => {
  it('a portal moves the player across and does not bounce them straight back', () => {
    const sim = new Sim(level('4-3'));
    const bot = new Bot(sim);
    bot.walk(0, -3, { tol: 0.2, until: (s) => s.player.x > 10 });
    expect(sim.snapshot().player.x).toBeGreaterThan(18);
    until(bot, () => false, 120); // stand on the arrival pad
    expect(sim.snapshot().player.x).toBeGreaterThan(18);
    bot.walk(20, -2);
    bot.walk(20, 1, { tol: 0.2, until: (s) => s.player.x < 10 }); // step back on: goes home again
    expect(sim.snapshot().player.x).toBeLessThan(5);
    sim.dispose();
  });

  it('4-1 星門: an unpowered gate does nothing', () => {
    const sim = new Sim(level('4-1'));
    const bot = new Bot(sim);
    bot.walk(3.5, 4);
    bot.walk(-2.5, -3, { tol: 0.2 });
    until(bot, () => false, 60);
    expect(sim.snapshot().player.z).toBeGreaterThan(-6);
    sim.dispose();
  });

  it('4-1 星門: echo powers the gate', () => {
    const sim = new Sim(level('4-1'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(3.5, 4);
    sim.stopRecording();
    until(bot, (s) => s.portals[0] === true);
    bot.walk(-2.5, -3, { tol: 0.2, until: (s) => s.player.z < -15 });
    bot.walk(0, -27, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('4-2 遠方的開關: alone, the door shuts before you get back', () => {
    const sim = new Sim(level('4-2'));
    const bot = new Bot(sim);
    bot.walk(3, -2, { tol: 0.2, until: (s) => s.player.x < -10 });
    bot.walk(-20, -2.5);
    expect(sim.snapshot().plates[0]).toBe(true);
    bot.walk(-20, 2, { tol: 0.2, until: (s) => s.player.x > 0 });
    bot.walk(0, -6);
    bot.walk(0, -15, { max: 400 });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });

  it('4-2 遠方的開關: the echo goes through the gate and holds the far plate', () => {
    const sim = new Sim(level('4-2'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(3, -2, { tol: 0.2, until: (s) => s.player.x < -10 });
    bot.walk(-20, -2.5);
    sim.stopRecording();
    until(bot, (s) => s.doors[0]!.open > 0.99);
    bot.walk(0, -6);
    bot.walk(0, -15, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('4-3 彼岸的台階: cannot climb the far cliff alone', () => {
    const sim = new Sim(level('4-3'));
    const bot = new Bot(sim);
    bot.walk(0, -3, { tol: 0.2, until: (s) => s.player.x > 10 });
    bot.walk(20, -16, { max: 600, jump: Bot.fullJumps(() => true) });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });

  it('4-3 彼岸的台階: the echo crosses first and becomes the step', () => {
    const sim = new Sim(level('4-3'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(0, -3, { tol: 0.2, until: (s) => s.player.x > 10 });
    bot.walk(20, -11.6, { max: 400 });
    sim.stopRecording();
    bot.walk(0, -3, { tol: 0.2, until: (s) => s.player.x > 10 });
    // Step aside: the echo arrives on the same pad at the same moment and walks past.
    bot.walk(22.5, -1);
    until(bot, (s) => !s.echoes[0]!.playing);
    bot.walk(20, -9.6, { max: 400 });
    bot.walk(20, -16, { max: 600, jump: Bot.fullJumps((s) => s.player.z < -9.4 && s.player.z > -13) });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('4-4 雙星門: one echo is not enough', () => {
    const sim = new Sim(level('4-4'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-3.5, 4);
    sim.stopRecording();
    until(bot, (s) => s.portals[0] === true);
    bot.walk(3, -2, { tol: 0.2, until: (s) => s.player.x < -10 });
    bot.walk(-20, -2.5);
    bot.walk(-20, 2, { tol: 0.2, until: (s) => s.player.x > 0 });
    bot.walk(0, -4.8, { tol: 0.2, max: 400, until: (s) => s.player.z < -15 });
    expect(sim.snapshot().player.z).toBeGreaterThan(-10);
    sim.dispose();
  });

  it('4-4 雙星門: two echoes light both gates', () => {
    const sim = new Sim(level('4-4'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-3.5, 4);
    sim.stopRecording();
    sim.startRecording();
    until(bot, (s) => s.portals[0] === true);
    bot.walk(3, -2, { tol: 0.2, until: (s) => s.player.x < -10 });
    bot.walk(-20, -2.5);
    sim.stopRecording();
    until(bot, (s) => s.portals[1] === true);
    bot.walk(0, -4.8, { tol: 0.2, until: (s) => s.player.z < -15 });
    bot.walk(0, -27, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  const rideBridge = (bot: Bot) => {
    bot.walk(0, -5.6);
    until(bot, (s) => s.platforms[0]!.z > -7.7 && s.platforms[0]!.z < -7.5, 1200);
    bot.walk(0, -7.6, { tol: 0.3 });
    until(bot, (s) => s.platforms[0]!.z < -14.3);
    bot.walk(0, -16.8);
  };

  it('4-5 星門接力: bridge, gate and a guarded door, with two echoes', () => {
    const sim = new Sim(level('4-5'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(0, 9);
    sim.stopRecording();
    sim.startRecording();
    // Board before the first echo reaches its plate, so we leave with the bridge.
    bot.walk(0, -7.6, { tol: 0.3 });
    until(bot, (s) => s.platforms[0]!.z < -14.3);
    bot.walk(0, -16.8);
    bot.walk(3, -20);
    expect(sim.isRecording).toBe(true);
    sim.stopRecording();
    rideBridge(bot);
    bot.walk(-3, -21, { tol: 0.2, until: (s) => s.player.x > 10 });
    bot.walk(20, -31, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('4-5 星門接力: holding the far plate yourself leaves the door shut when you arrive', () => {
    const sim = new Sim(level('4-5'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(0, 9);
    sim.stopRecording();
    rideBridge(bot);
    bot.walk(3, -20);
    expect(sim.snapshot().plates[1]).toBe(true);
    bot.walk(-3, -21, { tol: 0.2, until: (s) => s.player.x > 10 });
    bot.walk(20, -31, { max: 400 });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });
});

/** Echo script for timing puzzles: stand on (x, z) and step off / back on at given ticks. */
function tapPlate(bot: Bot, x: number, z: number, offAt: number, onAgainAt?: number): void {
  bot.walk(x, z);
  until(bot, (s) => s.tick >= offAt, 900);
  bot.walk(x, z + 3);
  if (onAgainAt !== undefined) {
    until(bot, (s) => s.tick >= onAgainAt, 900);
    bot.walk(x, z);
  }
}

describe('Island 5 (switches and reversed doors)', () => {
  it('a reversed door starts open and closes while its plate is held', () => {
    const sim = new Sim(level('5-1'));
    const bot = new Bot(sim);
    expect(sim.snapshot().doors[1]!.open).toBe(1);
    bot.walk(-3, 2);
    until(bot, () => false, 90);
    const s = sim.snapshot();
    expect(s.doors[0]!.open).toBe(1);
    expect(s.doors[1]!.open).toBe(0);
    sim.dispose();
  });

  it('a switch flips on each new press and stays put in between', () => {
    const sim = new Sim(level('5-2'));
    const bot = new Bot(sim);
    bot.walk(-3, 2);
    expect(sim.snapshot().plates[0]).toBe(true);
    bot.walk(-3, 5);
    expect(sim.snapshot().plates[0]).toBe(true);
    bot.walk(-3, 2);
    expect(sim.snapshot().plates[0]).toBe(false);
    sim.dispose();
  });

  it('5-1 反向門: blocked alone', () => {
    const sim = new Sim(level('5-1'));
    const bot = new Bot(sim);
    bot.walk(-3, 2);
    bot.walk(0, -26, { max: 900 });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });

  it('5-1 反向門: the echo lets go after you pass the first door', () => {
    const sim = new Sim(level('5-1'));
    const bot = new Bot(sim);
    sim.startRecording();
    tapPlate(bot, -3, 2, 200);
    sim.stopRecording();
    bot.walk(0, -12);
    bot.walk(0, -26, { max: 900 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('5-2 開關: alone, flipping back from the far side shuts you out', () => {
    const sim = new Sim(level('5-2'));
    const bot = new Bot(sim);
    bot.walk(-3, 2);
    bot.walk(0, -12);
    bot.walk(0, -4);
    bot.walk(-3, 2);
    bot.walk(0, -26, { max: 900 });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });

  it('5-2 開關: the echo flips it on, then off again behind you', () => {
    const sim = new Sim(level('5-2'));
    const bot = new Bot(sim);
    sim.startRecording();
    tapPlate(bot, -3, 2, 40, 200);
    sim.stopRecording();
    bot.walk(0, -12);
    bot.walk(0, -26, { max: 900 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('5-3 開關浮橋: the switch runs the bridge, the echo holds the door', () => {
    const sim = new Sim(level('5-3'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-3.2, 1);
    sim.stopRecording();
    bot.walk(3.2, 1);
    bot.walk(0, -5.6);
    until(bot, (s) => s.platforms[0]!.z > -7.7 && s.platforms[0]!.z < -7.5 && s.tick > 100, 1200);
    bot.walk(0, -7.6, { tol: 0.3 });
    until(bot, (s) => s.platforms[0]!.z < -14.3);
    bot.walk(0, -22, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('5-3 開關浮橋: the bridge alone reaches a closed door', () => {
    const sim = new Sim(level('5-3'));
    const bot = new Bot(sim);
    bot.walk(3.2, 1);
    bot.walk(0, -5.6);
    until(bot, (s) => s.platforms[0]!.z > -7.7 && s.platforms[0]!.z < -7.5 && s.tick > 100, 1200);
    bot.walk(0, -7.6, { tol: 0.3 });
    until(bot, (s) => s.platforms[0]!.z < -14.3);
    bot.walk(0, -22, { max: 400 });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });

  it('5-4 三道門: on, off, on again', () => {
    const sim = new Sim(level('5-4'));
    const bot = new Bot(sim);
    sim.startRecording();
    tapPlate(bot, -3, 2, 200, 380);
    sim.stopRecording();
    bot.walk(0, -12);
    until(bot, (s) => s.doors[1]!.open > 0.99);
    bot.walk(0, -18);
    until(bot, (s) => s.doors[2]!.open > 0.99);
    bot.walk(0, -28, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('5-4 三道門: a single hold opens the first and last doors but never the middle one', () => {
    const sim = new Sim(level('5-4'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-3, 2);
    sim.stopRecording();
    bot.walk(0, -28, { max: 900 });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });

  it('5-5 雙重節拍: two echoes, two rhythms', () => {
    const sim = new Sim(level('5-5'));
    const bot = new Bot(sim);
    sim.startRecording();
    tapPlate(bot, -3, 2, 220);
    sim.stopRecording();
    sim.startRecording();
    tapPlate(bot, 3, 2, 400);
    sim.stopRecording();
    bot.walk(0, -11.5);
    until(bot, (s) => s.doors[1]!.open > 0.99);
    bot.walk(0, -21.5);
    until(bot, (s) => s.doors[3]!.open > 0.99);
    bot.walk(0, -31, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });
});
