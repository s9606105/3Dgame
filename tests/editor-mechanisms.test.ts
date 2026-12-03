import { beforeAll, describe, expect, it } from 'vitest';
import { type CustomLevel, GRID, LIFT_RISE, TFAN_SECONDS, Tile, cellCenter, compile, decodeLevel, emptyLevel, encodeLevel } from '../src/sim/custom';
import { Sim, initPhysics } from '../src/sim/sim';
import { Bot } from './bot';

beforeAll(async () => {
  await initPhysics();
});

const IDLE = { moveX: 0, moveZ: 0, jump: false };

/** Starter map with the far end raised to a 2.4 m cliff (goal on top). */
function cliffLevel(withLift: boolean): CustomLevel {
  const lv = emptyLevel();
  for (let z = 2; z <= 5; z++) for (let x = 5; x < 9; x++) lv.tiles[z * GRID + x] = Tile.Cliff;
  if (withLift) lv.objs.push({ k: 'lift', x: 7, z: 6, c: 0, r: 0 });
  return lv;
}

describe('editor mechanisms: belt, lift, timed fan', () => {
  it('a belt carries you the way its arrow points', () => {
    const lv = emptyLevel();
    lv.objs.push({ k: 'belt', x: 6, z: 10, c: 0, r: 1 }); // → (+x)
    const sim = new Sim(compile(lv));
    const bot = new Bot(sim);
    const c = cellCenter(6, 10, lv.tiles);
    bot.walk(c.x, c.z, { tol: 0.1 });
    const x0 = sim.snapshot().player.x;
    bot.idle(20);
    expect(sim.snapshot().player.x - x0).toBeGreaterThan(0.4);
    sim.dispose();
  });

  it('the cliff needs the lift: ride it up and walk to the goal', () => {
    const no = new Sim(compile(cliffLevel(false)));
    const g = cellCenter(7, 3, cliffLevel(false).tiles);
    new Bot(no).walk(g.x, g.z, { max: 600, jump: () => true });
    expect(no.status).toBe('playing');
    no.dispose();

    const lv = cliffLevel(true);
    const sim = new Sim(compile(lv));
    const bot = new Bot(sim);
    const lift = cellCenter(7, 6, lv.tiles);
    const base = sim.snapshot().platforms[0]!.y;
    bot.walk(lift.x, lift.z + 1.6, { tol: 0.1 });
    // Wait for the lift to come back down, then step on and ride it up.
    bot.run(600, () => IDLE, (s) => s.platforms[0]!.y > base + 1);
    bot.run(600, () => IDLE, (s) => s.platforms[0]!.y < base + 0.01);
    bot.walk(lift.x, lift.z, { tol: 0.15 });
    bot.run(400, () => IDLE, (s) => s.player.y > LIFT_RISE - 0.1);
    expect(sim.snapshot().player.y).toBeGreaterThan(LIFT_RISE - 0.1);
    bot.walk(g.x, g.z, { max: 400 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('a timed fan blows on the loop clock: on, off, on', () => {
    const lv = emptyLevel();
    lv.objs.push({ k: 'tfan', x: 6, z: 10, c: 0, r: 0 });
    const sim = new Sim(compile(lv));
    const bot = new Bot(sim);
    const on = (t: number) => {
      bot.run(1000, () => IDLE, (s) => s.tick >= t);
      return sim.snapshot().fans[0];
    };
    const T = TFAN_SECONDS * 60;
    expect(on(10)).toBe(true);
    expect(on(T + 10)).toBe(false);
    expect(on(2 * T + 10)).toBe(true);
    sim.rewind();
    sim.step(IDLE);
    expect(sim.snapshot().fans[0]).toBe(true);
    sim.dispose();
  });

  it('new kinds survive a link; old kinds keep their rotation rules', async () => {
    const lv = emptyLevel();
    lv.objs.push({ k: 'belt', x: 6, z: 10, c: 1, r: 3 }, { k: 'lift', x: 6, z: 8, c: 2, r: 0 }, { k: 'tfan', x: 8, z: 8, c: 3, r: 0 }, { k: 'door', x: 8, z: 6, c: 0, r: 3 });
    const back = await decodeLevel(await encodeLevel(lv));
    expect(back.objs.find((o) => o.k === 'belt')!.r).toBe(3);
    expect(back.objs.find((o) => o.k === 'door')!.r).toBe(1); // clamped
    const def = compile(back);
    expect(def.conveyors).toHaveLength(1);
    expect(def.platforms).toHaveLength(1);
    expect(def.fans[0]!.cycle).toBe(TFAN_SECONDS);
  });
});
