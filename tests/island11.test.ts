import { beforeAll, describe, expect, it } from 'vitest';
import { LEVELS } from '../src/sim/levels';
import { Sim, initPhysics } from '../src/sim/sim';
import { Bot } from './bot';

beforeAll(async () => {
  await initPhysics();
});

const level = (id: string) => LEVELS.find((l) => l.id === id)!;
const jumpAlways = () => Bot.fullJumps(() => true);
/** Hop until on top of the ledge (its face is at z = -4), then walk to the goal. */
const jumpToLedge = () => Bot.fullJumps((s) => s.player.z > -4.6);

describe('Island 11 (carrying crates)', () => {
  it('picks up a crate in reach, carries it overhead, sets it down in front', () => {
    const sim = new Sim(level('11-1'));
    const bot = new Bot(sim);
    bot.walk(-3, 3.2);
    bot.grab();
    let s = sim.snapshot();
    expect(s.boxes[0]!.held).toBe(true);
    expect(s.boxes[0]!.y).toBeGreaterThan(1.8);
    bot.walk(0, 3.2);
    s = sim.snapshot();
    expect(s.boxes[0]!.x).toBeCloseTo(s.player.x, 1);
    bot.grab();
    bot.idle(40);
    s = sim.snapshot();
    expect(s.boxes[0]!.held).toBe(false);
    expect(s.boxes[0]!.y).toBeCloseTo(0.5, 1);
    expect(s.boxes[0]!.x).toBeGreaterThan(s.player.x + 0.8); // dropped in front (facing +x)
    sim.dispose();
  });

  it('nothing in reach: grab is refused', () => {
    const sim = new Sim(level('11-1'));
    const bot = new Bot(sim);
    bot.grab();
    expect(sim.drainEvents().some((e) => e.type === 'grabDeny')).toBe(true);
    expect(sim.snapshot().boxes[0]!.held).toBe(false);
    sim.dispose();
  });

  it('a rewind puts the crate back', () => {
    const sim = new Sim(level('11-1'));
    const bot = new Bot(sim);
    bot.walk(-3, 3.2);
    bot.grab();
    sim.rewind();
    const b = sim.snapshot().boxes[0]!;
    expect(b.held).toBe(false);
    expect(b.x).toBeCloseTo(-3, 3);
    expect(sim.snapshot().player.held).toBe(-1);
    sim.dispose();
  });

  it('11-1 搬箱子: you on the plate, the door shuts before you reach it', () => {
    const sim = new Sim(level('11-1'));
    const bot = new Bot(sim);
    bot.walk(3.5, 4.5);
    bot.walk(0, -9, { max: 600 });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });

  it('11-1 搬箱子: the crate holds the plate', () => {
    const sim = new Sim(level('11-1'));
    const bot = new Bot(sim);
    bot.walk(-3, 3.2);
    bot.grab();
    bot.walk(2.5, 4.5);
    bot.grab();
    bot.idle(30);
    expect(sim.snapshot().plates[0]).toBe(true);
    bot.walk(0, -9, { max: 900 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('11-2 墊腳箱: the cliff is too high without the crate', () => {
    const sim = new Sim(level('11-2'));
    const bot = new Bot(sim);
    bot.walk(0, -8, { max: 600, jump: jumpAlways() });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });

  it('11-2 墊腳箱: crate at the wall, then two hops', () => {
    const sim = new Sim(level('11-2'));
    const bot = new Bot(sim);
    bot.walk(2, 3.2);
    bot.grab();
    bot.walk(0, -1);
    bot.walk(0, -2.4, { tol: 0.1 });
    bot.grab();
    bot.idle(30);
    bot.walk(0, -8, { max: 600, jump: jumpToLedge() });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('11-3 兩塊板子: one echo alone opens only half the lock', () => {
    const sim = new Sim(level('11-3'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-4, 2);
    sim.stopRecording();
    bot.walk(4, 2);
    bot.walk(0, -10, { max: 600 });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });

  it('11-3 兩塊板子: echo on one plate, crate on the other', () => {
    const sim = new Sim(level('11-3'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-4, 2);
    sim.stopRecording();
    bot.walk(0, 2.2);
    bot.grab();
    bot.walk(3, 2.2);
    bot.grab();
    bot.idle(30);
    expect(sim.snapshot().plates).toEqual([true, true]);
    bot.walk(0, -10, { max: 900 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('11-4 人梯: an echo without a crate is not tall enough', () => {
    const sim = new Sim(level('11-4'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(0, -3.4);
    sim.stopRecording();
    bot.walk(3, 3.2);
    bot.grab();
    bot.walk(0, -0.5);
    bot.grab();
    bot.idle(30);
    bot.walk(0, -8, { max: 600, jump: jumpAlways() });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });

  it('11-4 人梯: the echo holds a crate up at the wall; crate → crate → ledge', () => {
    const sim = new Sim(level('11-4'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-3, 3.2);
    bot.grab();
    bot.walk(0, -2.5);
    bot.walk(0, -3.4, { tol: 0.1 });
    sim.stopRecording();
    bot.idle(240);
    const s = sim.snapshot();
    expect(s.boxes[1]!.held).toBe(true);
    expect(s.boxes[1]!.y).toBeCloseTo(1.95, 1);
    bot.walk(3, 3.2);
    bot.grab();
    bot.walk(0, 1.5);
    bot.walk(0, 0.47, { tol: 0.1 });
    bot.grab(); // crate A lands 1.8 m short of the echo: room to reach full height before its crate
    bot.idle(30);
    bot.walk(0, -0.5, { tol: 0.15, jump: Bot.fullJumps((s) => s.player.y < 0.5) });
    bot.idle(40);
    expect(sim.snapshot().player.y).toBeCloseTo(1, 1);
    bot.walk(0, -3.3, { tol: 0.3, jump: Bot.fullJumps((s) => s.player.y < 1.5) });
    bot.idle(40);
    expect(sim.snapshot().player.y).toBeGreaterThan(2.4);
    bot.walk(0, -8, { max: 900, jump: jumpToLedge() });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('11-5 港口星門: the crate rides through the portal onto the far plate', () => {
    const sim = new Sim(level('11-5'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-4, 3);
    sim.stopRecording();
    bot.walk(-1, 1.2);
    bot.grab();
    bot.walk(3, 0, { until: (s) => s.player.x > 10 });
    expect(sim.snapshot().boxes[0]!.x).toBeGreaterThan(10);
    bot.walk(19.5, 0);
    bot.walk(18, 0, { tol: 0.1 });
    bot.grab();
    bot.idle(30);
    expect(sim.snapshot().plates[1]).toBe(true);
    bot.walk(20, -9, { max: 900 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('11-5 港口星門: no crate, nobody to hold the far door', () => {
    const sim = new Sim(level('11-5'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-4, 3);
    sim.stopRecording();
    bot.walk(3, 0, { until: (s) => s.player.x > 10 });
    bot.walk(17, 0);
    bot.walk(20, -9, { max: 600 });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });
});
