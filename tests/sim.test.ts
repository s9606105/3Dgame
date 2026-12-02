import { beforeAll, describe, expect, it } from 'vitest';
import { EchoTrack } from '../src/sim/echo';
import { LEVELS } from '../src/sim/levels';
import { Sim, initPhysics } from '../src/sim/sim';
import type { ActorPose } from '../src/sim/types';
import { Bot } from './bot';

beforeAll(async () => {
  await initPhysics();
});

function level(id: string) {
  const l = LEVELS.find((x) => x.id === id);
  if (!l) throw new Error(`no level ${id}`);
  return l;
}

describe('EchoTrack', () => {
  it('replays recorded poses bit-for-bit and freezes on the last one', () => {
    const t = new EchoTrack(100);
    for (let i = 0; i < 50; i++) {
      t.push({ x: i * 0.1 + 1e-9, y: Math.sqrt(i), z: -i / 3, yaw: i, speed: 2, grounded: i % 2 === 0 });
    }
    const out: ActorPose = { x: 0, y: 0, z: 0, yaw: 0, speed: 0, grounded: false };
    for (let i = 0; i < 50; i++) {
      t.sample(i, out);
      expect(out.x).toBe(i * 0.1 + 1e-9);
      expect(out.y).toBe(Math.sqrt(i));
      expect(out.z).toBe(-i / 3);
    }
    t.sample(500, out);
    expect(out.z).toBe(-49 / 3);
    expect(out.speed).toBe(0);
  });
});

describe('Sim', () => {
  it('is deterministic: the same inputs give the same world', () => {
    const run = () => {
      const sim = new Sim(level('1-3'));
      const bot = new Bot(sim);
      bot.walk(4, 4);
      bot.walk(4, -1.2, { max: 400 });
      bot.walk(-3, 0, { max: 400, jump: (s) => s.tick % 40 === 0 });
      const snap = JSON.stringify(sim.snapshot());
      sim.dispose();
      return snap;
    };
    expect(run()).toBe(run());
  });

  it('rewind restores boxes, doors and the player', () => {
    const sim = new Sim(level('1-3'));
    const bot = new Bot(sim);
    const before = sim.snapshot();
    bot.walk(4, 4);
    bot.walk(4, -1.2, { max: 400 });
    expect(sim.snapshot().boxes[0]!.z).toBeLessThan(0);
    sim.rewind();
    const after = sim.snapshot();
    expect(after.boxes).toEqual(before.boxes);
    expect(after.player.x).toBe(before.player.x);
    expect(after.player.z).toBe(before.player.z);
    expect(after.doors).toEqual(before.doors);
    sim.dispose();
  });

  it('an echo replays exactly what was recorded, every loop', () => {
    const sim = new Sim(level('1-1'));
    const bot = new Bot(sim);
    sim.startRecording();
    const recorded: number[] = [];
    bot.run(60, () => ({ moveX: -0.6, moveZ: -0.5, jump: false }));
    bot.run(1000, () => ({ moveX: 0, moveZ: 0, jump: false }), () => !sim.isRecording);
    expect(sim.echoCount).toBe(1);
    for (let loop = 0; loop < 3; loop++) {
      const xs: number[] = [];
      for (let i = 0; i < 200; i++) {
        sim.step({ moveX: loop * 0.05, moveZ: 0, jump: i % 30 === 0 });
        xs.push(sim.snapshot().echoes[0]!.x);
      }
      if (loop === 0) recorded.push(...xs);
      else expect(xs).toEqual(recorded);
      sim.rewind();
    }
    sim.dispose();
  });

  it('jump height clears an echo (1.4 m) but not a 2.4 m cliff', () => {
    const sim = new Sim(level('1-2'));
    let peak = 0;
    for (let i = 0; i < 90; i++) {
      sim.step({ moveX: 0, moveZ: 0, jump: true });
      peak = Math.max(peak, sim.snapshot().player.y);
    }
    expect(peak).toBeGreaterThan(1.55);
    expect(peak).toBeLessThan(2.3);
    sim.dispose();
  });
});

describe('Levels are solvable, and need their echoes', () => {
  it('1-1 初醒: blocked without an echo', () => {
    const sim = new Sim(level('1-1'));
    const bot = new Bot(sim);
    bot.walk(-3, 2.5);
    bot.walk(0, -17, { max: 600 });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });

  it('1-1 初醒: echo holds the plate', () => {
    const sim = new Sim(level('1-1'));
    const bot = new Bot(sim);
    expect(sim.startRecording()).toBe(true);
    bot.walk(-3, 2.5);
    bot.finishRecording();
    bot.walk(0, -17, { max: 900 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('1-2 踏腳石: cannot climb the cliff alone', () => {
    const sim = new Sim(level('1-2'));
    const bot = new Bot(sim);
    bot.walk(0, -12, { max: 600, jump: () => true });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });

  it('1-2 踏腳石: climbs on the echo', () => {
    const sim = new Sim(level('1-2'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(0, -6.6, { max: 400 });
    bot.finishRecording();
    // Approach, hop onto the echo's head, then onto the cliff.
    bot.walk(0, -4.6, { tol: 0.15 });
    bot.run(600, () => ({ moveX: 0, moveZ: 0, jump: false }), (s) => !s.echoes[0]!.playing);
    bot.walk(0, -12, { max: 600, jump: Bot.fullJumps((s) => s.player.z < -4.4 && s.player.z > -7) });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('1-3 雙重壓力: box on one plate, echo on the other', () => {
    const sim = new Sim(level('1-3'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-4, -2);
    bot.finishRecording();
    bot.walk(4, 4);
    bot.walk(4, -1.15, { max: 500 });
    const box = sim.snapshot().boxes[0]!;
    expect(Math.abs(box.z + 2)).toBeLessThan(0.9);
    bot.walk(2.2, -1.2);
    bot.walk(0, -6);
    bot.walk(0, -18, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('1-4 浮橋: rides the platform while the echo holds the plate', () => {
    const sim = new Sim(level('1-4'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(3.2, 1);
    bot.finishRecording();
    bot.walk(0, -5.5);
    // Wait for the platform to come back to our shore, board, ride, step off.
    bot.run(900, () => ({ moveX: 0, moveZ: 0, jump: false }), (s) => s.platforms[0]!.z > -7.7 && s.tick > 200);
    bot.walk(0, -7.6, { tol: 0.3 });
    bot.run(900, () => ({ moveX: 0, moveZ: 0, jump: false }), (s) => s.platforms[0]!.z < -14.3);
    bot.walk(0, -21, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('1-5 回聲合奏: two echoes chain two doors', () => {
    const sim = new Sim(level('1-5'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-3, 1);
    bot.finishRecording();
    sim.startRecording();
    bot.walk(0, -6.2);
    bot.walk(0, -14, { max: 400 });
    bot.walk(3, -15);
    bot.finishRecording();
    expect(sim.echoCount).toBe(2);
    bot.walk(0, -6.2);
    bot.walk(0, -25, { max: 900 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });
});

describe('Island 2 levels are solvable, and need their echoes', () => {
  it('2-1 彈跳: the pad alone reaches the ledge but the door stays shut', () => {
    const sim = new Sim(level('2-1'));
    const bot = new Bot(sim);
    bot.walk(0, -3.6, { tol: 0.2 });
    bot.walk(0, -12, { max: 600 });
    const s = sim.snapshot();
    expect(s.player.y).toBeGreaterThan(3); // made it onto the ledge
    expect(sim.status).toBe('playing'); // ...but the door is closed
    sim.dispose();
  });

  it('2-1 彈跳: echo on the plate, player bounces through', () => {
    const sim = new Sim(level('2-1'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(-3.2, 1.5);
    bot.finishRecording();
    bot.walk(0, -3.6, { tol: 0.2 });
    bot.walk(0, -12, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('2-2 雲上石階: cannot reach the top tier alone', () => {
    const sim = new Sim(level('2-2'));
    const bot = new Bot(sim);
    bot.walk(0, -3.6, { tol: 0.2 });
    bot.walk(0, -18, { max: 600, jump: Bot.fullJumps(() => true) });
    expect(sim.status).toBe('playing');
    sim.dispose();
  });

  it('2-2 雲上石階: the echo bounces up first and becomes a step', () => {
    const sim = new Sim(level('2-2'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(0, -3.6, { tol: 0.2 });
    bot.walk(0, -13.6, { max: 400 });
    bot.finishRecording();
    bot.walk(0, -3.6, { tol: 0.2 });
    bot.walk(0, -11.6, { max: 400 });
    bot.run(600, () => ({ moveX: 0, moveZ: 0, jump: false }), (s) => !s.echoes[0]!.playing);
    bot.walk(0, -18, { max: 600, jump: Bot.fullJumps((s) => s.player.z < -11.4 && s.player.z > -14) });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('2-3 接力: one echo drives the bridge, one holds the far plate', () => {
    const sim = new Sim(level('2-3'));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(0, 9);
    bot.finishRecording();
    sim.startRecording();
    // Board before the first echo reaches the plate, so we leave with the bridge.
    bot.walk(0, -7.6, { tol: 0.3 });
    bot.run(600, () => ({ moveX: 0, moveZ: 0, jump: false }), (s) => s.platforms[0]!.z < -14.3);
    bot.walk(0, -16.6);
    bot.walk(3, -18);
    expect(sim.isRecording).toBe(true); // the relay fits inside 8 s
    bot.finishRecording();
    expect(sim.echoCount).toBe(2);
    bot.walk(0, -5.6);
    bot.run(1200, () => ({ moveX: 0, moveZ: 0, jump: false }), (s) => s.platforms[0]!.z > -7.7 && s.tick > 400);
    bot.walk(0, -7.6, { tol: 0.3 });
    bot.run(900, () => ({ moveX: 0, moveZ: 0, jump: false }), (s) => s.platforms[0]!.z < -14.3);
    bot.walk(0, -16.6);
    bot.walk(0, -24, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });
});

describe('Robustness', () => {
  it('survives 6000 ticks of random input with echoes on every level (no NaN, no throw)', () => {
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (const l of LEVELS) {
      const sim = new Sim(l);
      for (let i = 0; i < 6000; i++) {
        if (i % 700 === 0) sim.startRecording();
        if (i % 700 === 350) sim.stopRecording();
        if (i === 4000) sim.deleteLastEcho();
        sim.step({ moveX: rnd() * 2 - 1, moveZ: rnd() * 2 - 1, jump: rnd() < 0.3 });
        if (sim.status === 'complete') sim.rewind();
      }
      const s = sim.snapshot();
      for (const v of [s.player.x, s.player.y, s.player.z, ...s.boxes.flatMap((b) => [b.x, b.y, b.z])]) {
        expect(Number.isFinite(v)).toBe(true);
      }
      sim.dispose();
    }
  });
});
