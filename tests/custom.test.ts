import { beforeAll, describe, expect, it } from 'vitest';
import { type CustomLevel, GRID, Tile, cellCenter, compile, decodeLevel, emptyLevel, encodeLevel, parseLevel, problems } from '../src/sim/custom';
import { Sim, initPhysics } from '../src/sim/sim';
import type { Snapshot } from '../src/sim/types';
import { Bot } from './bot';

beforeAll(async () => {
  await initPhysics();
});

const IDLE = { moveX: 0, moveZ: 0, jump: false };
const until = (bot: Bot, f: (s: Snapshot) => boolean, max = 900) => bot.run(max, () => IDLE, f);

/** Strip of floor down the middle, a yellow plate on a side bay, a yellow door across the strip. */
function doorLevel(): CustomLevel {
  const lv = emptyLevel();
  lv.name = '測試門';
  lv.tiles[10 * GRID + 9] = Tile.Floor; // side bay for the plate
  lv.objs.push({ k: 'plate', x: 9, z: 10, c: 0, r: 0 }, { k: 'door', x: 7, z: 6, c: 0, r: 0 });
  // Close the strip around the door so it is the only way through.
  for (const x of [5, 6, 8]) lv.tiles[6 * GRID + x] = Tile.Empty;
  return lv;
}

describe('custom levels', () => {
  it('the starter map is playable and its goal reachable', () => {
    const lv = emptyLevel();
    expect(problems(lv)).toEqual([]);
    const sim = new Sim(compile(lv));
    const bot = new Bot(sim);
    const g = cellCenter(7, 3, lv.tiles);
    bot.walk(g.x, g.z, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('round-trips through a short link', async () => {
    const lv = doorLevel();
    const code = await encodeLevel(lv);
    expect(code.length).toBeLessThan(300);
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(await decodeLevel(code)).toEqual(lv);
  });

  it('rejects malformed or hostile data', async () => {
    const good = doorLevel();
    const bad: unknown[] = [
      null,
      { ...good, v: 2 },
      { ...good, echoes: 9 },
      { ...good, tiles: good.tiles.slice(1) },
      { ...good, tiles: good.tiles.map(() => 99) },
      { ...good, objs: [{ k: 'nuke', x: 0, z: 0, c: 0, r: 0 }] },
      { ...good, objs: [{ k: 'plate', x: 99, z: 0, c: 0, r: 0 }] },
      { ...good, objs: [{ k: 'plate', x: 1, z: 1, c: 7, r: 0 }] },
      { ...good, objs: [{ k: 'plate', x: 1, z: 1 }, { k: 'door', x: 1, z: 1 }] },
      { ...good, objs: Array.from({ length: 200 }, (_, i) => ({ k: 'pad', x: i % GRID, z: 0 })) },
    ];
    for (const b of bad) expect(() => parseLevel(b)).toThrow();
    await expect(decodeLevel('!!!')).rejects.toThrow();
    await expect(decodeLevel('A'.repeat(9000))).rejects.toThrow();
  });

  it('trims names and strips control characters', () => {
    const lv = parseLevel({ ...emptyLevel(), name: '  一二三四五六七八九十一二三四五六七八九十多出來\u0007 ' });
    expect([...lv.name].length).toBe(20);
    expect(lv.name).not.toMatch(/\u0007/);
  });

  it('flags unplayable maps', () => {
    const lv = emptyLevel();
    lv.objs = lv.objs.filter((o) => o.k !== 'goal');
    lv.objs.push({ k: 'portal', x: 6, z: 5, c: 1, r: 0 }, { k: 'fan', x: 0, z: 0, c: 0, r: 0 });
    const p = problems(lv);
    expect(p.join()).toContain('終點');
    expect(p.join()).toContain('星門');
    expect(p.join()).toContain('空中');
  });

  it('merges same-terrain runs into few blocks', () => {
    const def = compile(emptyLevel());
    expect(def.blocks.length).toBe(GRID - 3); // one block per row of the starter strip
  });

  it('a plate-and-door level needs its echo, and works with one', () => {
    const lv = doorLevel();
    const plate = cellCenter(9, 10, lv.tiles);
    const goal = cellCenter(7, 3, lv.tiles);
    {
      const sim = new Sim(compile(lv));
      const bot = new Bot(sim);
      bot.walk(goal.x, goal.z, { max: 400 });
      expect(sim.status).toBe('playing');
      sim.dispose();
    }
    const sim = new Sim(compile(lv));
    const bot = new Bot(sim);
    sim.startRecording();
    bot.walk(plate.x, plate.z);
    sim.stopRecording();
    until(bot, (s) => s.doors[0]!.open > 0.99);
    bot.walk(0 + goal.x, goal.z, { max: 600 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });

  it('a fan with no plate of its colour always blows you up the tower', () => {
    const lv = emptyLevel();
    for (let x = 5; x < 9; x++) for (const z of [2, 3, 4]) lv.tiles[z * GRID + x] = Tile.Tower;
    lv.objs.push({ k: 'fan', x: 7, z: 5, c: 2, r: 0 });
    const sim = new Sim(compile(lv));
    const bot = new Bot(sim);
    const fan = cellCenter(7, 5, lv.tiles);
    bot.walk(fan.x, fan.z, { tol: 0.2 });
    until(bot, (s) => s.player.y > 7.2, 300);
    const goal = cellCenter(7, 3, lv.tiles);
    bot.walk(goal.x, goal.z, { max: 300 });
    expect(sim.status).toBe('complete');
    sim.dispose();
  });
});
