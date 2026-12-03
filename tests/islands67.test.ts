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

describe('Island 6 (crumbling tiles)', () => {
  it('a tile holds briefly, then drops whoever stands on it', () => {
    const sim = new Sim(level('6-1'));
    const bot = new Bot(sim);
    bot.walk(0, -6.8, { tol: 0.2 });
    expect(sim.snapshot().crumbles[0]!.shake).toBeGreaterThan(0);
    until(bot, () => false, 50);
    expect(sim.snapshot().player.y).toBeLessThan(-1);
    sim.dispose();
  });

  it('6-1 碎石: blocked alone', () => {
    const sim = new Sim(level('6-1'));
    const bot = new Bot(sim);
    bot.walk(3.5, 4);
    bot.walk(0, -21, { max: 600 });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });

  it('6-1 碎石: echo holds the plate, the player runs the tiles', () => {
    const sim = new Sim(level('6-1'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(3.5, 4);
    sim.stopRecording();
    until(bot, (s) => s.doors[0]!.open > 0.99);
    bot.walk(0, -21, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('6-2 先走的人: the echo takes the tiles, the player the bridge', () => {
    const sim = new Sim(level('6-2'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-7, -5);
    bot.walk(-7, -18.5, { max: 600 });
    expect(sim.snapshot().plates[0]).toBe(true);
    sim.stopRecording();
    bot.walk(4, -5);
    until(bot, (s) => s.doors[0]!.open > 0.99);
    bot.walk(4, -26, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('6-2 先走的人: following the echo over the same tiles drops you', () => {
    const sim = new Sim(level('6-2'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-7, -5);
    bot.walk(-7, -18.5, { max: 600 });
    sim.stopRecording();
    until(bot, (s) => s.tick > 200);
    const epoch = sim.epoch;
    bot.walk(-7, -5);
    bot.walk(-7, -18.5, { max: 400 });
    expect(sim.epoch).toBeGreaterThan(epoch); // fell into the void and the loop restarted
    sim.dispose();
  });

  it('6-3 單程票: echo crosses to the switch, player rides the fan', () => {
    const sim = new Sim(level('6-3'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-5, 0);
    bot.walk(-18, 0, { max: 600 });
    sim.stopRecording();
    until(bot, (s) => s.fans[0] === true);
    bot.walk(3, -9.1, { tol: 0.2 });
    until(bot, (s) => s.player.y > 7.2);
    bot.walk(3, -14, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('6-3 單程票: alone there is no way back from the switch', () => {
    const sim = new Sim(level('6-3'));
    const bot = new Bot(sim);
    bot.walk(-5, 0);
    bot.walk(-18, 0, { max: 600 });
    expect(sim.snapshot().fans[0]).toBe(true);
    const epoch = sim.epoch;
    bot.walk(-5, 0, { max: 600 });
    expect(sim.epoch).toBeGreaterThan(epoch); // the tiles are gone: back into the void
    sim.dispose();
  });

  it('6-4 兩條路: echo on the left row, player on the right', () => {
    const sim = new Sim(level('6-4'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-2, -5);
    bot.walk(-2, -17);
    bot.walk(0, -23.6, { max: 400 });
    sim.stopRecording();
    bot.walk(2, -5);
    bot.walk(2, -17);
    bot.walk(0, -21.6, { max: 400 });
    until(bot, (s) => !s.echoes[0]!.playing);
    bot.walk(0, -28, { max: 600, jump: Bot.fullJumps((s) => s.player.z < -21.4 && s.player.z > -25) });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('6-4 兩條路: cannot climb alone', () => {
    const sim = new Sim(level('6-4'));
    const bot = new Bot(sim);
    bot.walk(2, -5);
    bot.walk(2, -17);
    bot.walk(0, -28, { max: 600, jump: Bot.fullJumps(() => true) });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });

  it('6-5 碎石合奏: two echoes, three rows of tiles', () => {
    const sim = new Sim(level('6-5'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-5, 0);
    bot.walk(-18, 0, { max: 600 });
    sim.stopRecording();
    sim.startRecording();
    bot.walk(-2.5, -5);
    bot.walk(-2.5, -17);
    until(bot, (s) => s.doors[0]!.open > 0.6);
    bot.walk(0, -25.6, { max: 400 });
    expect(sim.isRecording).toBe(true);
    sim.stopRecording();
    bot.walk(2.5, -5);
    bot.walk(2.5, -17);
    bot.walk(0, -23.6, { max: 400 });
    until(bot, (s) => s.echoes.every((e) => !e.playing));
    bot.walk(0, -30, { max: 600, jump: Bot.fullJumps((s) => s.player.z < -23.4 && s.player.z > -27) });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });
});

describe('Island 7 (conveyors)', () => {
  it('a running belt carries the player faster than they can walk against it', () => {
    const sim = new Sim(level('7-1'));
    const bot = new Bot(sim);
    bot.walk(0, -22, { max: 300 });
    expect(sim.snapshot().player.z).toBeGreaterThan(-9);
    sim.dispose();
  });

  it('7-1 逆行輸送帶: echo stops the belt', () => {
    const sim = new Sim(level('7-1'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(3.5, 4);
    sim.stopRecording();
    until(bot, (s) => s.conveyors[0] === false);
    bot.walk(0, -22, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('7-2 單行道: alone the belt is a one-way trip', () => {
    const sim = new Sim(level('7-2'));
    const bot = new Bot(sim);
    bot.walk(6, 2);
    bot.walk(18, 2, { max: 400 });
    expect(sim.snapshot().plates[0]).toBe(true);
    bot.walk(4, 2, { max: 400 });
    expect(sim.snapshot().player.x).toBeGreaterThan(14);
    sim.dispose();
  });

  it('7-2 單行道: the echo rides out to the plate', () => {
    const sim = new Sim(level('7-2'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(6, 2);
    bot.walk(18, 2, { max: 400 });
    sim.stopRecording();
    until(bot, (s) => s.doors[0]!.open > 0.99);
    bot.walk(0, -15, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('7-3 停機開關: switch stops the belt, echo holds the door', () => {
    const sim = new Sim(level('7-3'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-3.2, 1);
    sim.stopRecording();
    bot.walk(3.2, 1);
    expect(sim.snapshot().conveyors[0]).toBe(false);
    bot.walk(0, -5);
    bot.walk(0, -22, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('7-3 停機開關: the belt alone leads to a shut door', () => {
    const sim = new Sim(level('7-3'));
    const bot = new Bot(sim);
    bot.walk(3.2, 1);
    bot.walk(0, -5);
    bot.walk(0, -22, { max: 600 });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });

  it('7-4 風之工坊: one echo stops the belt, one powers the fan', () => {
    const sim = new Sim(level('7-4'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(3.5, 4);
    sim.stopRecording();
    sim.startRecording();
    until(bot, (s) => s.conveyors[0] === false);
    bot.walk(0, -19);
    bot.walk(-4, -22);
    sim.stopRecording();
    until(bot, (s) => s.conveyors[0] === false);
    bot.walk(0, -19);
    bot.walk(3, -25.1, { tol: 0.2 });
    until(bot, (s) => s.player.y > 7.2);
    bot.walk(3, -30, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('7-4 風之工坊: with one echo the fan stops when you leave its plate', () => {
    const sim = new Sim(level('7-4'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(3.5, 4);
    sim.stopRecording();
    until(bot, (s) => s.conveyors[0] === false);
    bot.walk(0, -19);
    bot.walk(-4, -22);
    expect(sim.snapshot().fans[0]).toBe(true);
    bot.walk(3, -25.1, { tol: 0.2 });
    until(bot, (s) => s.player.y > 2, 200);
    expect(sim.snapshot().player.y).toBeLessThan(1);
    sim.dispose();
  });

  it('7-5 工坊終章: belt, gate, tiles and door', () => {
    const sim = new Sim(level('7-5'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(3.5, 4);
    sim.stopRecording();
    sim.startRecording();
    until(bot, (s) => s.conveyors[0] === false);
    bot.walk(0, -19);
    bot.walk(-3, -21, { tol: 0.2, until: (s) => s.player.x > 10 });
    bot.walk(20, -23);
    sim.stopRecording();
    until(bot, (s) => s.conveyors[0] === false);
    bot.walk(0, -19);
    until(bot, (s) => s.doors[0]!.open > 0.99);
    bot.walk(0, -37, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('7-5 工坊終章: holding the far plate yourself, the door shuts before you reach it', () => {
    const sim = new Sim(level('7-5'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(3.5, 4);
    sim.stopRecording();
    until(bot, (s) => s.conveyors[0] === false);
    bot.walk(0, -19);
    bot.walk(-3, -21, { tol: 0.2, until: (s) => s.player.x > 10 });
    bot.walk(20, -23);
    expect(sim.snapshot().plates[1]).toBe(true);
    bot.walk(20, -19, { tol: 0.2, until: (s) => s.player.x < 10 });
    bot.walk(0, -20);
    bot.walk(0, -37, { max: 600 });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });
});
