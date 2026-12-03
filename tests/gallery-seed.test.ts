/**
 * The curated levels bundled with the game (src/game/gallery.json): the fallback when the live
 * gallery on GitHub is unreachable. Each one is built here, proven solvable by a bot, and its
 * link code is checked against the JSON. Regenerate with GEN_GALLERY=1 npx vitest run tests/gallery-seed.test.ts.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { type CustomLevel, GRID, Tile, cellCenter, compile, decodeLevel, emptyLevel, encodeLevel, problems } from '../src/sim/custom';
import { Sim, initPhysics } from '../src/sim/sim';
import { Bot } from './bot';

const OUT = new URL('../src/game/gallery.json', import.meta.url);
const AUTHOR = '回聲島工作室';

beforeAll(async () => {
  await initPhysics();
});

const at = (lv: CustomLevel, x: number, z: number) => cellCenter(x, z, lv.tiles);
const set = (lv: CustomLevel, x: number, z: number, t: Tile) => (lv.tiles[z * GRID + x] = t);
/** A 4-wide strip (columns 5..8, rows 1..12) with spawn at the near end. */
function strip(name: string, hint: string, echoes: number): CustomLevel {
  const lv = emptyLevel();
  lv.name = name;
  lv.hint = hint;
  lv.echoes = echoes;
  for (let z = 1; z < GRID - 1; z++) for (let x = 5; x < 9; x++) set(lv, x, z, Tile.Floor);
  lv.objs = [{ k: 'spawn', x: 7, z: 11, c: 0, r: 0 }];
  return lv;
}
/** Wall off a row except column 7, where a door goes. */
function doorRow(lv: CustomLevel, z: number, c: number): void {
  for (const x of [5, 6, 8]) set(lv, x, z, Tile.Empty);
  lv.objs.push({ k: 'door', x: 7, z, c, r: 0 });
}

interface Seed {
  lv: CustomLevel;
  solve: (sim: Sim, bot: Bot, lv: CustomLevel) => void;
}

const SEEDS: Seed[] = [
  {
    lv: (() => {
      const lv = strip('箱子與回聲', '門要兩塊黃色板子一起壓住。', 1);
      set(lv, 9, 9, Tile.Floor);
      set(lv, 4, 9, Tile.Floor);
      lv.objs.push({ k: 'plate', x: 9, z: 9, c: 0, r: 0 }, { k: 'plate', x: 4, z: 9, c: 0, r: 0 });
      doorRow(lv, 6, 0);
      lv.objs.push({ k: 'box', x: 6, z: 10, c: 0, r: 0 }, { k: 'goal', x: 7, z: 3, c: 0, r: 0 });
      return lv;
    })(),
    solve: (sim, bot, lv) => {
      const p1 = at(lv, 9, 9);
      const box = at(lv, 6, 10);
      const p2 = at(lv, 4, 9);
      sim.startRecording();
      bot.walk(p1.x, p1.z);
      sim.stopRecording();
      bot.walk(box.x, box.z + 1.3);
      bot.grab();
      bot.walk(p2.x + 3, p2.z);
      bot.walk(p2.x + 0.97, p2.z, { tol: 0.1 });
      bot.grab();
      bot.idle(30);
      const door = at(lv, 7, 6);
      bot.walk(door.x, door.z + 3);
      const g = at(lv, 7, 3);
      bot.walk(g.x, g.z, { max: 900 });
    },
  },
  {
    lv: (() => {
      const lv = strip('高台接力', '有人顧門，你才能把箱子搬到崖壁下。', 1);
      for (let z = 1; z <= 4; z++) for (let x = 5; x < 9; x++) set(lv, x, z, Tile.Cliff);
      set(lv, 9, 10, Tile.Floor);
      lv.objs.push({ k: 'plate', x: 9, z: 10, c: 1, r: 0 });
      doorRow(lv, 7, 1);
      lv.objs.push({ k: 'box', x: 5, z: 10, c: 0, r: 0 }, { k: 'goal', x: 7, z: 2, c: 0, r: 0 });
      return lv;
    })(),
    solve: (sim, bot, lv) => {
      const pl = at(lv, 9, 10);
      const box = at(lv, 5, 10);
      sim.startRecording();
      bot.walk(pl.x, pl.z);
      sim.stopRecording();
      bot.walk(box.x, box.z + 1.3);
      bot.grab();
      const door = at(lv, 7, 7);
      bot.walk(door.x, door.z + 2);
      bot.walk(door.x, -1);
      bot.walk(door.x, -2.4, { tol: 0.1 });
      bot.grab();
      bot.idle(30);
      const g = at(lv, 7, 2);
      bot.walk(g.x, g.z, { max: 900, jump: Bot.fullJumps((s) => s.player.z > -4.6) });
    },
  },
  {
    lv: (() => {
      const lv = strip('風之塔', '風扇只在紫色板子被壓住時轉。', 1);
      for (let z = 1; z <= 3; z++) for (let x = 5; x < 9; x++) set(lv, x, z, Tile.Tower);
      set(lv, 9, 9, Tile.Floor);
      lv.objs.push({ k: 'plate', x: 9, z: 9, c: 2, r: 0 }, { k: 'fan', x: 7, z: 4, c: 2, r: 0 }, { k: 'goal', x: 7, z: 2, c: 0, r: 0 });
      return lv;
    })(),
    solve: (sim, bot, lv) => {
      const pl = at(lv, 9, 9);
      sim.startRecording();
      bot.walk(pl.x, pl.z);
      sim.stopRecording();
      const fan = at(lv, 7, 4);
      bot.walk(fan.x, fan.z, { tol: 0.2 });
      bot.run(240, () => ({ moveX: 0, moveZ: 0, jump: false }), (s) => s.player.y > 7.2);
      const g = at(lv, 7, 2);
      bot.walk(g.x, g.z, { max: 900 });
    },
  },
];

describe('bundled gallery levels', () => {
  for (const s of SEEDS) {
    it(`${s.lv.name}: valid and solvable`, () => {
      expect(problems(s.lv)).toEqual([]);
      const sim = new Sim(compile(s.lv));
      s.solve(sim, new Bot(sim), s.lv);
      expect(sim.status).toBe('complete');
      sim.dispose();
    });
  }

  it('gallery.json matches these levels', async () => {
    const entries = await Promise.all(SEEDS.map(async (s) => ({ title: s.lv.name, author: AUTHOR, code: await encodeLevel(s.lv) })));
    if (process.env.GEN_GALLERY) writeFileSync(OUT, JSON.stringify(entries, null, 1) + '\n');
    const saved = JSON.parse(readFileSync(OUT, 'utf8')) as { title: string; author: string; code: string }[];
    expect(saved).toEqual(entries);
    for (const e of saved) expect((await decodeLevel(e.code)).name).toBe(e.title);
  });
});
