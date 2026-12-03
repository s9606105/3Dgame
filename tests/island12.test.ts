import { beforeAll, describe, expect, it } from 'vitest';
import { EchoTrack } from '../src/sim/echo';
import { LEVELS } from '../src/sim/levels';
import { Sim, initPhysics } from '../src/sim/sim';
import type { ActorPose } from '../src/sim/types';
import { Bot } from './bot';

beforeAll(async () => {
  await initPhysics();
});

const level = (id: string) => LEVELS.find((l) => l.id === id)!;
/** Climb onto the echo standing at the wall (face z = 2), then onto the 2.4 m plateau. */
const climb = () => Bot.fullJumps((s) => s.player.z < 4.6 && s.player.z > 1.5);

describe('Island 12 (reverse echoes)', () => {
  it('a reversed track starts at the end and freezes on the first pose', () => {
    const t = new EchoTrack(10);
    for (let i = 0; i < 5; i++) t.push({ x: i, y: 0, z: 0, yaw: 0, speed: 1, grounded: true, held: 2 });
    const out: ActorPose = { x: 0, y: 0, z: 0, yaw: 0, speed: 0, grounded: true };
    expect(t.sample(0, out, true).x).toBe(4);
    expect(t.sample(3, out, true).x).toBe(1);
    expect(out.held).toBe(-1);
    expect(t.sample(99, out, true)).toMatchObject({ x: 0, speed: 0 });
  });

  it('the echo appears where the recording ended and walks home', () => {
    const sim = new Sim(level('12-1'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-5, 5);
    sim.stopRecording();
    let s = sim.snapshot();
    expect(s.echoes[0]!.x).toBeCloseTo(-5, 0);
    expect(s.echoes[0]!.reverse).toBe(true);
    bot.idle(200);
    s = sim.snapshot();
    expect(s.echoes[0]!.x).toBeCloseTo(0, 1);
    expect(s.echoes[0]!.z).toBeCloseTo(5, 1);
    sim.dispose();
  });

  it('12-1 倒帶: stopping right on the plate leaves it at once', () => {
    const sim = new Sim(level('12-1'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-5, 5);
    sim.stopRecording();
    bot.walk(0, -8, { max: 600 });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });

  it('12-1 倒帶: wait on the plate until the recording ends', () => {
    const sim = new Sim(level('12-1'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-5, 5);
    bot.finishRecording();
    bot.walk(0, -8, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('12-2 先後顛倒: left then right (forward thinking) fails', () => {
    const sim = new Sim(level('12-2'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-4, 4);
    bot.idle(90);
    bot.walk(4, 4);
    bot.finishRecording();
    bot.walk(0, -9, { max: 900 });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });

  it('12-2 先後顛倒: right first, finish on the left', () => {
    const sim = new Sim(level('12-2'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(4, 4);
    bot.idle(90);
    bot.walk(-4, 4);
    bot.finishRecording();
    bot.walk(0, -9, { max: 900 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('12-3 回家: stopping on the far plate opens only the far door', () => {
    const sim = new Sim(level('12-3'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-6, 6);
    sim.stopRecording();
    bot.walk(0, -14, { max: 900 });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });

  it('12-3 回家: the echo holds the near door, then comes home to the start plate', () => {
    const sim = new Sim(level('12-3'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-6, 6);
    bot.finishRecording();
    bot.walk(0, -14, { max: 1200 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('12-4 倒著的人梯: the wall is too high without a step', () => {
    const sim = new Sim(level('12-4'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-5, 7);
    bot.finishRecording();
    bot.walk(0, -8, { max: 600, jump: () => true });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });

  it('12-4 倒著的人梯: one echo opens the door, the other waits at the wall', () => {
    const sim = new Sim(level('12-4'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-5, 7);
    bot.finishRecording();
    sim.startRecording();
    bot.walk(0, 2.4, { tol: 0.1 });
    bot.finishRecording();
    bot.walk(0, 4.6, { tol: 0.15 });
    bot.walk(0, -8, { max: 600, jump: climb() });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('12-5 倒流灣: everything at once', () => {
    const sim = new Sim(level('12-5'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(4, 5);
    bot.idle(90);
    bot.walk(-4, 5);
    bot.finishRecording();
    sim.startRecording();
    bot.walk(0, 2.4, { tol: 0.1 });
    bot.finishRecording();
    bot.walk(0, 4.6, { tol: 0.15 });
    bot.walk(0, -1, { max: 400, jump: climb() });
    expect(sim.snapshot().player.y).toBeGreaterThan(2.3);
    bot.walk(0, -11, { max: 900 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('12-5 倒流灣: doors in forward order fail', () => {
    const sim = new Sim(level('12-5'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-4, 5);
    bot.idle(90);
    bot.walk(4, 5);
    bot.finishRecording();
    sim.startRecording();
    bot.walk(0, 2.4, { tol: 0.1 });
    bot.finishRecording();
    bot.walk(0, 4.6, { tol: 0.15 });
    bot.walk(0, -1, { max: 400, jump: climb() });
    bot.walk(0, -11, { max: 900 });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });
});
