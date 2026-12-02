/**
 * MODULE: sim/levels
 * Purpose: Declarative level data for the first island.
 * Use case: Add a level by appending a LevelDef; the sim and renderer build everything from it.
 *
 * Conventions: metres, +y up, the player starts near +z and progresses toward -z.
 * A block is described by its centre and full size. Ground tops sit at y = 0 unless noted.
 */

import type { Vec3 } from './types';

export type BlockStyle = 'ground' | 'stone' | 'ledge';

export interface BlockDef {
  center: Vec3;
  size: Vec3;
  style: BlockStyle;
}

export interface PlateDef {
  /** Centre of the plate's top surface. */
  pos: Vec3;
  /** Half extents on x / z. */
  half: { x: number; z: number };
  /** Colour group shared with the doors / platforms it drives. */
  link: number;
}

export interface DoorDef {
  /** Centre of the closed door. */
  center: Vec3;
  size: Vec3;
  /** Opens only while ALL of these plates are pressed. */
  plates: number[];
  link: number;
}

export interface PlatformDef {
  from: Vec3;
  to: Vec3;
  size: Vec3;
  /** Metres per second. */
  speed: number;
  /** Moves only while ALL of these plates are pressed; empty = always moving. */
  plates: number[];
  link: number;
}

export interface BoxDef {
  center: Vec3;
  /** Full edge length of the cube. */
  size: number;
}

export interface PadDef {
  /** Centre of the pad's top surface. */
  pos: Vec3;
  half: { x: number; z: number };
  /** Launch speed in m/s (peak height ≈ power² / 52). */
  power: number;
}

export interface LevelDef {
  id: string;
  /** 1-based island number, used for grouping in the UI. */
  island: number;
  name: string;
  hint: string;
  spawn: Vec3;
  /** Initial camera / facing yaw in radians (0 = facing -z). */
  spawnYaw: number;
  goal: Vec3;
  maxEchoes: number;
  echoSeconds: number;
  blocks: BlockDef[];
  plates: PlateDef[];
  doors: DoorDef[];
  platforms: PlatformDef[];
  boxes: BoxDef[];
  pads: PadDef[];
}

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** Ground slab whose top face is at `top`, spanning [x0,x1] × [z0,z1]. */
function ground(x0: number, x1: number, z0: number, z1: number, top = 0, depth = 2, style: BlockStyle = 'ground'): BlockDef {
  return {
    center: v((x0 + x1) / 2, top - depth / 2, (z0 + z1) / 2),
    size: v(x1 - x0, depth, z1 - z0),
    style,
  };
}

export const ISLAND_NAMES = ['', '第一座島 · 微風草原', '第二座島 · 雲上石階'];

type RawLevel = Omit<LevelDef, 'island' | 'pads'> & { pads?: PadDef[] };
const island = (n: number, levels: RawLevel[]): LevelDef[] => levels.map((l) => ({ ...l, island: n, pads: l.pads ?? [] }));

const ISLAND_1: RawLevel[] = [
  {
    id: '1-1',
    name: '初醒',
    hint: '站上壓力板，門就會打開；可是一離開，門就關上。按 R 錄下 8 秒的自己，讓回聲替你守住壓力板。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(0, 0, -17),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -6, 6), ground(-1.5, 1.5, -12, -6), ground(-5, 5, -21, -12)],
    plates: [{ pos: v(-3, 0, 2.5), half: { x: 0.8, z: 0.8 }, link: 0 }],
    doors: [{ center: v(0, 1.3, -8), size: v(3, 2.6, 0.4), plates: [0], link: 0 }],
    platforms: [],
    boxes: [],
  },
  {
    id: '1-2',
    name: '踏腳石',
    hint: '懸崖太高，跳不上去。回聲是實體，你可以踩在它頭上。',
    spawn: v(0, 0, 5),
    spawnYaw: 0,
    goal: v(0, 2.4, -12),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -7, 7), ground(-5, 5, -16, -7, 2.4, 5.4, 'stone')],
    plates: [],
    doors: [],
    platforms: [],
    boxes: [],
  },
  {
    id: '1-3',
    name: '雙重壓力',
    hint: '兩塊壓力板要同時有重量，門才會開。只有一個回聲……木箱也算重量。',
    spawn: v(0, 0, 5),
    spawnYaw: 0,
    goal: v(0, 0, -18),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-6, 6, -7, 7), ground(-1.5, 1.5, -13, -7), ground(-5, 5, -22, -13)],
    plates: [
      { pos: v(-4, 0, -2), half: { x: 0.8, z: 0.8 }, link: 1 },
      { pos: v(4, 0, -2), half: { x: 0.8, z: 0.8 }, link: 1 },
    ],
    doors: [{ center: v(0, 1.3, -9), size: v(3, 2.6, 0.4), plates: [0, 1], link: 1 }],
    platforms: [],
    boxes: [{ center: v(4, 0.5, 2.5), size: 1 }],
  },
  {
    id: '1-4',
    name: '浮橋',
    hint: '浮橋只在壓力板被踩住時移動。讓回聲留在岸上，你去搭橋。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(0, 0, -21),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -6, 6), ground(-5, 5, -25, -16)],
    plates: [{ pos: v(3.2, 0, 1), half: { x: 0.8, z: 0.8 }, link: 2 }],
    doors: [],
    platforms: [
      { from: v(0, -0.25, -7.6), to: v(0, -0.25, -14.4), size: v(3, 0.5, 3), speed: 2.4, plates: [0], link: 2 },
    ],
    boxes: [],
  },
  {
    id: '1-5',
    name: '回聲合奏',
    hint: '兩道門，兩塊壓力板，一塊在第一道門後面。你需要兩個回聲同時幫忙。',
    spawn: v(0, 0, 5),
    spawnYaw: 0,
    goal: v(0, 0, -25),
    maxEchoes: 2,
    echoSeconds: 8,
    blocks: [
      ground(-5, 5, -6, 7),
      ground(-1.5, 1.5, -11, -6),
      ground(-5, 5, -17, -11),
      ground(-1.5, 1.5, -21, -17),
      ground(-5, 5, -29, -21),
    ],
    plates: [
      { pos: v(-3, 0, 1), half: { x: 0.8, z: 0.8 }, link: 0 },
      { pos: v(3, 0, -15), half: { x: 0.8, z: 0.8 }, link: 3 },
    ],
    doors: [
      { center: v(0, 1.3, -8), size: v(3, 2.6, 0.4), plates: [0], link: 0 },
      { center: v(0, 1.3, -19), size: v(3, 2.6, 0.4), plates: [1], link: 3 },
    ],
    platforms: [],
    boxes: [],
  },
];

const ISLAND_2: RawLevel[] = [
  {
    id: '2-1',
    name: '彈跳',
    hint: '踩上彈跳墊就能飛上高台。可是高台上的門，要有人踩住下面的壓力板才會開。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(0, 3.2, -12),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -6, 6), ground(-5, 5, -15, -6, 3.2, 6.2, 'stone')],
    plates: [{ pos: v(-3.2, 0, 1.5), half: { x: 0.8, z: 0.8 }, link: 0 }],
    doors: [{ center: v(0, 3.2 + 1.3, -9), size: v(10, 2.6, 0.4), plates: [0], link: 0 }],
    platforms: [],
    boxes: [],
    pads: [{ pos: v(0, 0, -3.6), half: { x: 0.8, z: 0.8 }, power: 14 }],
  },
  {
    id: '2-2',
    name: '雲上石階',
    hint: '彈跳墊只能送你到第一層。第二層還要再高一點……讓回聲先上去等你。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(0, 5.6, -18),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -6, 6), ground(-5, 5, -14, -6, 3.2, 6.2, 'stone'), ground(-5, 5, -22, -14, 5.6, 8.6, 'stone')],
    plates: [],
    doors: [],
    platforms: [],
    boxes: [],
    pads: [{ pos: v(0, 0, -3.6), half: { x: 0.8, z: 0.8 }, power: 14 }],
  },
  {
    id: '2-3',
    name: '接力',
    hint: '一個回聲讓浮橋動起來，另一個搭橋過去守住對岸的壓力板。時間抓好，最後換你上橋。',
    spawn: v(0, 0, 0),
    spawnYaw: 0,
    goal: v(0, 0, -24),
    maxEchoes: 2,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -6, 11), ground(-5, 5, -27, -16)],
    plates: [
      { pos: v(0, 0, 9), half: { x: 0.8, z: 0.8 }, link: 2 },
      { pos: v(3, 0, -18), half: { x: 0.8, z: 0.8 }, link: 1 },
    ],
    doors: [{ center: v(0, 1.3, -21), size: v(10, 2.6, 0.4), plates: [1], link: 1 }],
    platforms: [
      { from: v(0, -0.25, -7.6), to: v(0, -0.25, -14.4), size: v(3, 0.5, 3), speed: 2.4, plates: [0], link: 2 },
    ],
    boxes: [],
  },
];

export const LEVELS: LevelDef[] = [...island(1, ISLAND_1), ...island(2, ISLAND_2)];
