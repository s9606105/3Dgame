/**
 * MODULE: sim/levels
 * Purpose: Declarative level data for every island.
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
  /** A switch: each new press flips it on or off, instead of being on only while weighted. */
  toggle?: boolean;
  /** A timer plate: stays on for this many seconds after the weight leaves. */
  timer?: number;
}

export interface DoorDef {
  /** Centre of the closed door. */
  center: Vec3;
  size: Vec3;
  /** Opens only while ALL of these plates are pressed. */
  plates: number[];
  link: number;
  /** Reversed: open by default, closed while the plates are pressed. */
  invert?: boolean;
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

export interface FanDef {
  /** Centre of the fan's top surface (the column starts here). */
  pos: Vec3;
  half: { x: number; z: number };
  /** Height of the column above `pos`; the player hovers with their feet at its top. */
  height: number;
  /** Blows only while ALL of these plates are pressed; empty = always on. */
  plates: number[];
  link: number;
  /** Reverse the logic: blows until the plates are pressed. */
  invert?: boolean;
}

export interface PortalDef {
  /** Centres of the two pads (top surface). Stepping on either sends you to the other. */
  a: Vec3;
  b: Vec3;
  half: { x: number; z: number };
  /** Works only while ALL of these plates are pressed; empty = always on. */
  plates: number[];
  link: number;
}

export interface CrumbleDef {
  /** Centre and full size of a stone tile that falls a moment after anything stands on it. */
  center: Vec3;
  size: Vec3;
}

export interface ConveyorDef {
  /** Centre and full size of the belt; its top is walkable. */
  center: Vec3;
  size: Vec3;
  /** Surface speed in m/s while running. */
  vel: { x: number; z: number };
  /** Runs only while ALL of these plates are pressed; empty = always running. */
  plates: number[];
  /** Reversed: runs unless the plates are pressed. */
  invert?: boolean;
  link: number;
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
  fans: FanDef[];
  portals: PortalDef[];
  crumbles: CrumbleDef[];
  conveyors: ConveyorDef[];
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

export const ISLAND_NAMES = ['', '第一座島 · 微風草原', '第二座島 · 雲上石階', '第三座島 · 風之遺跡', '第四座島 · 星門群島', '第五座島 · 機關迴廊', '第六座島 · 碎石小徑', '第七座島 · 齒輪工坊', '第八座島 · 時鐘塔', '第九座島 · 交會之地', '第十座島 · 回聲之心'];

type RawLevel = Omit<LevelDef, 'island' | 'pads' | 'fans' | 'portals' | 'boxes' | 'platforms' | 'crumbles' | 'conveyors'> & {
  crumbles?: CrumbleDef[];
  conveyors?: ConveyorDef[];
  pads?: PadDef[];
  fans?: FanDef[];
  portals?: PortalDef[];
  boxes?: BoxDef[];
  platforms?: PlatformDef[];
};
const island = (n: number, levels: RawLevel[]): LevelDef[] =>
  levels.map((l) => ({
    ...l,
    island: n,
    pads: l.pads ?? [],
    fans: l.fans ?? [],
    portals: l.portals ?? [],
    boxes: l.boxes ?? [],
    platforms: l.platforms ?? [],
    crumbles: l.crumbles ?? [],
    conveyors: l.conveyors ?? [],
  }));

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
  {
    id: '2-4',
    name: '高處的開關',
    hint: '這次壓力板在高台上，門在下面。踩住開關的人，趕不上關門前跑到門口。',
    spawn: v(1.5, 0, 4),
    spawnYaw: 0,
    goal: v(0, 0, -18),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [
      ground(-7, 5, -10, 6),
      ground(-7, -3.4, -4, 2, 3.2, 3.2, 'stone'),
      ground(-1.5, 1.5, -14, -10),
      ground(-5, 5, -22, -14),
    ],
    plates: [{ pos: v(-5.2, 3.2, -1), half: { x: 0.8, z: 0.8 }, link: 0 }],
    doors: [{ center: v(0, 1.3, -12), size: v(3, 2.6, 0.4), plates: [0], link: 0 }],
    platforms: [],
    boxes: [],
    pads: [{ pos: v(-1.6, 0, -1), half: { x: 0.8, z: 0.8 }, power: 14 }],
  },
  {
    id: '2-5',
    name: '回聲階梯',
    hint: '三層石階，一層比一層高。第一個回聲當第一級台階，第二個回聲要踩著第一個爬上去當第二級。按 R 可以提早結束錄製。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(0, 8, -21),
    maxEchoes: 2,
    echoSeconds: 8,
    blocks: [
      ground(-5, 5, -6, 6),
      ground(-5, 5, -12, -6, 3.2, 6.2, 'stone'),
      ground(-5, 5, -18, -12, 5.6, 8.6, 'stone'),
      ground(-5, 5, -24, -18, 8, 11, 'stone'),
    ],
    plates: [],
    doors: [],
    platforms: [],
    boxes: [],
    pads: [{ pos: v(0, 0, -3.6), half: { x: 0.8, z: 0.8 }, power: 14 }],
  },
];

const ISLAND_3: RawLevel[] = [
  {
    id: '3-1',
    name: '上升氣流',
    hint: '風扇會把你吹上高台，飄到頂端時往前走就能上去。可是風扇要有人踩住壓力板才會轉。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(0, 6, -12),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -8, 6), ground(-5, 5, -16, -8, 6, 8, 'stone')],
    plates: [{ pos: v(3.5, 0, 3), half: { x: 0.8, z: 0.8 }, link: 0 }],
    doors: [],
    platforms: [],
    boxes: [],
    fans: [{ pos: v(0, 0, -6.9), half: { x: 0.9, z: 0.9 }, height: 6.5, plates: [0], link: 0 }],
  },
  {
    id: '3-2',
    name: '風的開關',
    hint: '控制風扇的壓力板在左邊的高台上，彈跳墊可以送人上去。',
    spawn: v(2.5, 0, 4),
    spawnYaw: 0,
    goal: v(3, 7, -14),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [
      ground(-7, 7, -10, 6),
      ground(-7, -3.4, -4, 2, 3.2, 3.2, 'stone'),
      ground(-7, 7, -18, -10, 7, 9, 'stone'),
    ],
    plates: [{ pos: v(-5.2, 3.2, -1), half: { x: 0.8, z: 0.8 }, link: 3 }],
    doors: [],
    platforms: [],
    boxes: [],
    pads: [{ pos: v(-1.6, 0, -1), half: { x: 0.8, z: 0.8 }, power: 14 }],
    fans: [{ pos: v(3, 0, -9.1), half: { x: 0.9, z: 0.9 }, height: 7.5, plates: [0], link: 3 }],
  },
  {
    id: '3-3',
    name: '連鎖氣流',
    hint: '一號風扇送人上右邊的平台，平台上的壓力板控制二號風扇。兩個回聲，一個接一個。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(-3, 9, -15),
    maxEchoes: 2,
    echoSeconds: 8,
    blocks: [
      ground(-7, 7, -10, 6),
      ground(3.4, 7, -8, 0, 4.5, 4.5, 'stone'),
      ground(-7, 7, -20, -10, 9, 11, 'stone'),
    ],
    plates: [
      { pos: v(-4.5, 0, 3), half: { x: 0.8, z: 0.8 }, link: 0 },
      { pos: v(5.4, 4.5, -4), half: { x: 0.8, z: 0.8 }, link: 3 },
    ],
    doors: [],
    platforms: [],
    boxes: [],
    fans: [
      { pos: v(2.5, 0, -4), half: { x: 0.9, z: 0.9 }, height: 5, plates: [0], link: 0 },
      { pos: v(-3, 0, -9.1), half: { x: 0.9, z: 0.9 }, height: 9.5, plates: [1], link: 3 },
    ],
  },
  {
    id: '3-4',
    name: '風箱',
    hint: '風扇要兩塊壓力板同時有重量才會轉。木箱和回聲各負責一塊。',
    spawn: v(0, 0, 5),
    spawnYaw: 0,
    goal: v(0, 6, -12),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-6, 6, -8, 7), ground(-6, 6, -16, -8, 6, 8, 'stone')],
    plates: [
      { pos: v(-4, 0, -2), half: { x: 0.8, z: 0.8 }, link: 1 },
      { pos: v(4, 0, -2), half: { x: 0.8, z: 0.8 }, link: 1 },
    ],
    doors: [],
    platforms: [],
    boxes: [{ center: v(4, 0.5, 2.5), size: 1 }],
    fans: [{ pos: v(0, 0, -6.9), half: { x: 0.9, z: 0.9 }, height: 6.5, plates: [0, 1], link: 1 }],
  },
  {
    id: '3-5',
    name: '回聲交響',
    hint: '終章。風扇、門、風扇：每一個機關都要有人守著。最多三個回聲，想清楚誰先誰後。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(-4, 9, -15),
    maxEchoes: 3,
    echoSeconds: 8,
    blocks: [
      ground(-8, 8, -10, 6),
      ground(-8, -4.4, -4, 4, 4.5, 4.5, 'stone'),
      ground(8, 16, -6, 2),
      ground(-8, 8, -20, -10, 9, 11, 'stone'),
    ],
    plates: [
      { pos: v(5, 0, 4), half: { x: 0.8, z: 0.8 }, link: 0 },
      { pos: v(-6.4, 4.5, 0), half: { x: 0.8, z: 0.8 }, link: 3 },
      { pos: v(12, 0, -2), half: { x: 0.8, z: 0.8 }, link: 2 },
    ],
    doors: [{ center: v(8.2, 1.3, -2), size: v(0.4, 2.6, 8), plates: [1], link: 3 }],
    platforms: [],
    boxes: [],
    fans: [
      { pos: v(-3.5, 0, 0), half: { x: 0.9, z: 0.9 }, height: 5, plates: [0], link: 0 },
      { pos: v(-4, 0, -9.1), half: { x: 0.9, z: 0.9 }, height: 9.5, plates: [2], link: 2 },
    ],
  },
];

const PAD = { x: 0.8, z: 0.8 };
const GATE = { x: 0.9, z: 0.9 };

const ISLAND_4: RawLevel[] = [
  {
    id: '4-1',
    name: '星門',
    hint: '踩上發光的星門，就會被傳送到另一端的星門。可是這座星門要有人踩住壓力板才會亮。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(0, 0, -27),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -6, 7), ground(-5, 5, -30, -20)],
    plates: [{ pos: v(3.5, 0, 4), half: PAD, link: 0 }],
    doors: [],
    portals: [{ a: v(-2.5, 0, -3), b: v(0, 0, -23), half: GATE, plates: [0], link: 0 }],
  },
  {
    id: '4-2',
    name: '遠方的開關',
    hint: '壓力板在另一座小島上，只有星門到得了。門卻在這一邊。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(0, 0, -15),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -6, 7), ground(-1.5, 1.5, -12, -6), ground(-5, 5, -18, -12), ground(-24, -16, -5, 5)],
    plates: [{ pos: v(-20, 0, -2.5), half: PAD, link: 1 }],
    doors: [{ center: v(0, 1.3, -9), size: v(3, 2.6, 0.4), plates: [0], link: 1 }],
    portals: [{ a: v(3, 0, -2), b: v(-20, 0, 2), half: GATE, plates: [], link: 2 }],
  },
  {
    id: '4-3',
    name: '彼岸的台階',
    hint: '星門另一端有一道矮崖，一個人跳不上去。讓回聲先過去，在崖邊等你。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(20, 2.4, -16),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -6, 7), ground(15, 25, -12, 4), ground(15, 25, -20, -12, 2.4, 4.4, 'stone')],
    plates: [],
    doors: [],
    portals: [{ a: v(0, 0, -3), b: v(20, 0, 1), half: GATE, plates: [], link: 2 }],
  },
  {
    id: '4-4',
    name: '雙星門',
    hint: '一號星門通往西邊小島，那裡的壓力板點亮二號星門。兩個回聲，各守一塊。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(0, 0, -27),
    maxEchoes: 2,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -7, 7), ground(-24, -16, -5, 5), ground(-5, 5, -30, -20)],
    plates: [
      { pos: v(-3.5, 0, 4), half: PAD, link: 0 },
      { pos: v(-20, 0, -2.5), half: PAD, link: 3 },
    ],
    doors: [],
    portals: [
      { a: v(3, 0, -2), b: v(-20, 0, 2), half: GATE, plates: [0], link: 0 },
      { a: v(0, 0, -4.8), b: v(0, 0, -23), half: GATE, plates: [1], link: 3 },
    ],
  },
  {
    id: '4-5',
    name: '星門接力',
    hint: '浮橋送你到中間的島，星門再送你到終點島。可是終點前的門，要有人在中間島上守著。',
    spawn: v(0, 0, 0),
    spawnYaw: 0,
    goal: v(20, 0, -31),
    maxEchoes: 2,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -6, 11), ground(-5, 5, -24, -16), ground(15, 25, -34, -16)],
    plates: [
      { pos: v(0, 0, 9), half: PAD, link: 2 },
      { pos: v(3, 0, -20), half: PAD, link: 1 },
    ],
    doors: [{ center: v(20, 1.3, -26), size: v(10, 2.6, 0.4), plates: [1], link: 1 }],
    platforms: [
      { from: v(0, -0.25, -7.6), to: v(0, -0.25, -14.4), size: v(3, 0.5, 3), speed: 2.4, plates: [0], link: 2 },
    ],
    portals: [{ a: v(-3, 0, -21), b: v(20, 0, -19.5), half: GATE, plates: [], link: 3 }],
  },
];

/** A straight corridor of doors from z0 to z1 (x in [-1.5, 1.5]). */
const corridor = (z0: number, z1: number) => ground(-1.5, 1.5, z1, z0);

const ISLAND_5: RawLevel[] = [
  {
    id: '5-1',
    name: '反向門',
    hint: '畫叉的門是反的：壓力板被踩住時它關上，放開才打開。兩道門，要在對的時候放開。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(0, 0, -26),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -6, 7), corridor(-6, -22), ground(-5, 5, -30, -22)],
    plates: [{ pos: v(-3, 0, 2), half: PAD, link: 0 }],
    doors: [
      { center: v(0, 1.3, -9), size: v(3, 2.6, 0.4), plates: [0], link: 0 },
      { center: v(0, 1.3, -15), size: v(3, 2.6, 0.4), plates: [0], link: 0, invert: true },
    ],
  },
  {
    id: '5-2',
    name: '開關',
    hint: '圓形的是開關：踩一下打開，再踩一下關上，不用一直站著。可是你只能在門的這一邊按它。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(0, 0, -26),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -6, 7), corridor(-6, -22), ground(-5, 5, -30, -22)],
    plates: [{ pos: v(-3, 0, 2), half: PAD, link: 1, toggle: true }],
    doors: [
      { center: v(0, 1.3, -9), size: v(3, 2.6, 0.4), plates: [0], link: 1 },
      { center: v(0, 1.3, -15), size: v(3, 2.6, 0.4), plates: [0], link: 1, invert: true },
    ],
  },
  {
    id: '5-3',
    name: '開關浮橋',
    hint: '開關讓浮橋一直來回，你自己就能搭。可是對岸的門，要有人一直踩著壓力板。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(0, 0, -22),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -6, 6), ground(-5, 5, -25, -16)],
    plates: [
      { pos: v(3.2, 0, 1), half: PAD, link: 2, toggle: true },
      { pos: v(-3.2, 0, 1), half: PAD, link: 0 },
    ],
    doors: [{ center: v(0, 1.3, -19), size: v(10, 2.6, 0.4), plates: [1], link: 0 }],
    platforms: [
      { from: v(0, -0.25, -7.6), to: v(0, -0.25, -14.4), size: v(3, 0.5, 3), speed: 2.4, plates: [0], link: 2 },
    ],
  },
  {
    id: '5-4',
    name: '三道門',
    hint: '開、關、開。三道門跟著同一塊壓力板，回聲要踩、放開、再踩，節奏抓對你才過得去。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(0, 0, -28),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -6, 7), corridor(-6, -24), ground(-5, 5, -32, -24)],
    plates: [{ pos: v(-3, 0, 2), half: PAD, link: 3 }],
    doors: [
      { center: v(0, 1.3, -9), size: v(3, 2.6, 0.4), plates: [0], link: 3 },
      { center: v(0, 1.3, -15), size: v(3, 2.6, 0.4), plates: [0], link: 3, invert: true },
      { center: v(0, 1.3, -21), size: v(3, 2.6, 0.4), plates: [0], link: 3 },
    ],
  },
  {
    id: '5-5',
    name: '雙重節拍',
    hint: '兩塊壓力板，各管一正一反兩道門。兩個回聲，各自踩住再在對的時候放開。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(0, 0, -31),
    maxEchoes: 2,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -6, 7), corridor(-6, -27), ground(-5, 5, -35, -27)],
    plates: [
      { pos: v(-3, 0, 2), half: PAD, link: 0 },
      { pos: v(3, 0, 2), half: PAD, link: 1 },
    ],
    doors: [
      { center: v(0, 1.3, -9), size: v(3, 2.6, 0.4), plates: [0], link: 0 },
      { center: v(0, 1.3, -14), size: v(3, 2.6, 0.4), plates: [0], link: 0, invert: true },
      { center: v(0, 1.3, -19), size: v(3, 2.6, 0.4), plates: [1], link: 1 },
      { center: v(0, 1.3, -24), size: v(3, 2.6, 0.4), plates: [1], link: 1, invert: true },
    ],
  },
];

/** A row of n crumbling tiles starting at the edge `from`, stepping along -z (or -x). */
function tiles(axis: 'z' | 'x', across: number, from: number, n: number): CrumbleDef[] {
  return Array.from({ length: n }, (_, k) => {
    const along = from - 0.8 - k * 1.6;
    return axis === 'z'
      ? { center: v(across, -0.3, along), size: v(2.4, 0.6, 1.5) }
      : { center: v(along, -0.3, across), size: v(1.5, 0.6, 2.4) };
  });
}

const ISLAND_6: RawLevel[] = [
  {
    id: '6-1',
    name: '碎石',
    hint: '黃色的碎石踩上去一下就會掉落，別停下來。對岸的門要有人踩住壓力板。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(0, 0, -21),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -6, 7), ground(-5, 5, -24, -15.5)],
    plates: [{ pos: v(3.5, 0, 4), half: PAD, link: 0 }],
    doors: [{ center: v(0, 1.3, -18), size: v(10, 2.6, 0.4), plates: [0], link: 0 }],
    crumbles: tiles('z', 0, -6, 6),
  },
  {
    id: '6-2',
    name: '先走的人',
    hint: '回聲走過的碎石一樣會掉。讓它走左邊的碎石路去踩壓力板，你走右邊的橋。',
    spawn: v(0, 0, 3),
    spawnYaw: 0,
    goal: v(4, 0, -26),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-9, 7, -6, 6), ground(-9, -5, -21, -15.5), ground(2.5, 5.5, -16, -6), ground(1, 7, -30, -16)],
    plates: [{ pos: v(-7, 0, -18.5), half: PAD, link: 1 }],
    doors: [{ center: v(4, 1.3, -11), size: v(3, 2.6, 0.4), plates: [0], link: 1 }],
    crumbles: tiles('z', -7, -6, 6),
  },
  {
    id: '6-3',
    name: '單程票',
    hint: '西邊小島的壓力板控制風扇。碎石路只能走一次，去了就回不來。',
    spawn: v(0, 0, 3),
    spawnYaw: 0,
    goal: v(3, 7, -14),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-6, 6, -10, 6), ground(-21, -15.5, -3, 3), ground(-6, 6, -18, -10, 7, 9, 'stone')],
    plates: [{ pos: v(-18, 0, 0), half: PAD, link: 3 }],
    fans: [{ pos: v(3, 0, -9.1), half: { x: 0.9, z: 0.9 }, height: 7.5, plates: [0], link: 3 }],
    doors: [],
    crumbles: tiles('x', 0, -6, 6),
  },
  {
    id: '6-4',
    name: '兩條路',
    hint: '對岸的矮崖要踩著回聲上去。可是碎石只能走一次……還好有兩排。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(0, 2.4, -28),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -6, 6), ground(-5, 5, -24, -15.5), ground(-5, 5, -32, -24, 2.4, 4.4, 'stone')],
    plates: [],
    doors: [],
    crumbles: [...tiles('z', -2, -6, 6), ...tiles('z', 2, -6, 6)],
  },
  {
    id: '6-5',
    name: '碎石合奏',
    hint: '一個回聲走西邊的碎石去開門，一個回聲走北邊的碎石到崖下當台階。北邊有兩排，留一排給自己。',
    spawn: v(0, 0, 3),
    spawnYaw: 0,
    goal: v(0, 2.4, -30),
    maxEchoes: 2,
    echoSeconds: 8,
    blocks: [
      ground(-6, 6, -6, 6),
      ground(-21, -15.5, -3, 3),
      ground(-6, 6, -26, -15.5),
      ground(-6, 6, -34, -26, 2.4, 4.4, 'stone'),
    ],
    plates: [{ pos: v(-18, 0, 0), half: PAD, link: 1 }],
    doors: [{ center: v(0, 1.3, -18.5), size: v(12, 2.6, 0.4), plates: [0], link: 1 }],
    crumbles: [...tiles('x', 0, -6, 6), ...tiles('z', -2.5, -6, 6), ...tiles('z', 2.5, -6, 6)],
  },
];

/** Belt helper: spans [x0,x1] × [z0,z1] with its top at y = 0. */
function belt(x0: number, x1: number, z0: number, z1: number, vel: { x: number; z: number }, plates: number[], link: number, invert = false): ConveyorDef {
  return { center: v((x0 + x1) / 2, -0.25, (z0 + z1) / 2), size: v(x1 - x0, 0.5, z1 - z0), vel, plates, link, invert };
}

const ISLAND_7: RawLevel[] = [
  {
    id: '7-1',
    name: '逆行輸送帶',
    hint: '輸送帶往回跑，比你走得還快。壓力板可以讓它停下來。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(0, 0, -22),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -6, 7), ground(-5, 5, -26, -18)],
    plates: [{ pos: v(3.5, 0, 4), half: PAD, link: 0 }],
    doors: [],
    conveyors: [belt(-1.5, 1.5, -18, -6, { x: 0, z: 7 }, [0], 0, true)],
  },
  {
    id: '7-2',
    name: '單行道',
    hint: '輸送帶會把人送到東邊的小島，可是回不來。門在這一邊。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(0, 0, -15),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -6, 7), ground(-1.5, 1.5, -12, -6), ground(-5, 5, -18, -12), ground(15, 21, -1, 5)],
    plates: [{ pos: v(18, 0, 2), half: PAD, link: 2 }],
    doors: [{ center: v(0, 1.3, -9), size: v(3, 2.6, 0.4), plates: [0], link: 2 }],
    conveyors: [belt(5, 15, 0.5, 3.5, { x: 6, z: 0 }, [], 2)],
  },
  {
    id: '7-3',
    name: '停機開關',
    hint: '圓形開關讓輸送帶停下，你自己就能走過去。對岸的門還要有人守著壓力板。',
    spawn: v(0, 0, 3),
    spawnYaw: 0,
    goal: v(0, 0, -22),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -6, 6), ground(-5, 5, -25, -16)],
    plates: [
      { pos: v(3.2, 0, 1), half: PAD, link: 2, toggle: true },
      { pos: v(-3.2, 0, 1), half: PAD, link: 0 },
    ],
    doors: [{ center: v(0, 1.3, -19), size: v(10, 2.6, 0.4), plates: [1], link: 0 }],
    conveyors: [belt(-1.5, 1.5, -16, -6, { x: 0, z: 7 }, [0], 2, true)],
  },
  {
    id: '7-4',
    name: '風之工坊',
    hint: '一個回聲讓輸送帶停下，一個回聲過去踩住風扇的壓力板。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(3, 7, -30),
    maxEchoes: 2,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -6, 7), ground(-6, 6, -26, -18), ground(-6, 6, -34, -26, 7, 9, 'stone')],
    plates: [
      { pos: v(3.5, 0, 4), half: PAD, link: 0 },
      { pos: v(-4, 0, -22), half: PAD, link: 3 },
    ],
    doors: [],
    conveyors: [belt(-1.5, 1.5, -18, -6, { x: 0, z: 7 }, [0], 0, true)],
    fans: [{ pos: v(3, 0, -25.1), half: { x: 0.9, z: 0.9 }, height: 7.5, plates: [1], link: 3 }],
  },
  {
    id: '7-5',
    name: '工坊終章',
    hint: '輸送帶、星門、碎石、門。兩個回聲：一個停下輸送帶，一個穿過星門去開門。碎石留給自己走。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(0, 0, -37),
    maxEchoes: 2,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -6, 7), ground(-5, 5, -24, -18), ground(16, 24, -25, -17), ground(-5, 5, -40, -32)],
    plates: [
      { pos: v(3.5, 0, 4), half: PAD, link: 0 },
      { pos: v(20, 0, -23), half: PAD, link: 1 },
    ],
    doors: [{ center: v(0, 1.3, -34), size: v(10, 2.6, 0.4), plates: [1], link: 1 }],
    conveyors: [belt(-1.5, 1.5, -18, -6, { x: 0, z: 7 }, [0], 0, true)],
    portals: [{ a: v(-3, 0, -21), b: v(20, 0, -19), half: GATE, plates: [], link: 3 }],
    crumbles: tiles('z', 0, -24, 5),
  },
];

const FAN = { x: 0.9, z: 0.9 };

const ISLAND_8: RawLevel[] = [
  {
    id: '8-1',
    name: '計時板',
    hint: '有光環的是計時壓力板：離開後還會亮幾秒，光環縮完才關。一個人跑不到門口。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(0, 0, -17),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -6, 7), ground(-1.5, 1.5, -14, -6), ground(-5, 5, -20, -14)],
    plates: [{ pos: v(-3.5, 0, 4), half: PAD, link: 0, timer: 2 }],
    doors: [{ center: v(0, 1.3, -12), size: v(3, 2.6, 0.4), plates: [0], link: 0 }],
  },
  {
    id: '8-2',
    name: '一人兩役',
    hint: '計時板讓回聲不必一直站著。踩一下，趁門還開著，去做第二件事。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(0, 0, -23),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-6, 6, -6, 7), ground(-1.5, 1.5, -20, -6), ground(-5, 5, -26, -20)],
    plates: [
      { pos: v(-4, 0, 4), half: PAD, link: 0, timer: 2 },
      { pos: v(4, 0, -3), half: PAD, link: 1 },
    ],
    doors: [
      { center: v(0, 1.3, -11), size: v(3, 2.6, 0.4), plates: [0], link: 0 },
      { center: v(0, 1.3, -17), size: v(3, 2.6, 0.4), plates: [1], link: 1 },
    ],
  },
  {
    id: '8-3',
    name: '計時風扇',
    hint: '計時板讓風扇多轉幾秒，夠你飛上去。高台上的門，還要有人站在另一塊壓力板上。',
    spawn: v(0, 0, 3),
    spawnYaw: 0,
    goal: v(3, 7, -16),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-7, 7, -10, 6), ground(-7, 7, -18, -10, 7, 9, 'stone')],
    plates: [
      { pos: v(-5, 0, 3), half: PAD, link: 0, timer: 5 },
      { pos: v(5, 0, 3), half: PAD, link: 1 },
    ],
    doors: [{ center: v(0, 8.3, -13), size: v(14, 2.6, 0.4), plates: [1], link: 1 }],
    fans: [{ pos: v(3, 0, -9.1), half: FAN, height: 7.5, plates: [0], link: 0 }],
  },
  {
    id: '8-4',
    name: '三重計時',
    hint: '三道門，一個回聲。兩道門跟著計時板，最後一道要一直踩著。讓它依序踩過三塊板。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(0, 0, -29),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-6, 6, -6, 7), ground(-1.5, 1.5, -26, -6), ground(-5, 5, -32, -26)],
    plates: [
      { pos: v(-4, 0, 4), half: PAD, link: 0, timer: 2 },
      { pos: v(4, 0, 4), half: PAD, link: 1, timer: 2 },
      { pos: v(4, 0, -3), half: PAD, link: 2 },
    ],
    doors: [
      { center: v(0, 1.3, -10), size: v(3, 2.6, 0.4), plates: [0], link: 0 },
      { center: v(0, 1.3, -16), size: v(3, 2.6, 0.4), plates: [1], link: 1 },
      { center: v(0, 1.3, -22), size: v(3, 2.6, 0.4), plates: [2], link: 2 },
    ],
  },
  {
    id: '8-5',
    name: '時鐘塔頂',
    hint: '風扇跟著計時板，塔頂的門要兩塊壓力板同時有人。兩個回聲，一個要做兩件事。',
    spawn: v(0, 0, 3),
    spawnYaw: 0,
    goal: v(3, 7, -16),
    maxEchoes: 2,
    echoSeconds: 8,
    blocks: [ground(-7, 7, -10, 6), ground(-7, 7, -18, -10, 7, 9, 'stone')],
    plates: [
      { pos: v(-5, 0, 3), half: PAD, link: 0, timer: 4 },
      { pos: v(5, 0, 3), half: PAD, link: 1 },
      { pos: v(-5, 0, -4), half: PAD, link: 1 },
    ],
    doors: [{ center: v(0, 8.3, -13), size: v(14, 2.6, 0.4), plates: [1, 2], link: 1 }],
    fans: [{ pos: v(3, 0, -9.1), half: FAN, height: 7.5, plates: [0], link: 0 }],
  },
];

const ISLAND_9: RawLevel[] = [
  {
    id: '9-1',
    name: '迂迴',
    hint: '碎石路通往壓力板，輸送帶通往門。開關能讓輸送帶停下。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(20, 0, 0),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -6, 7), ground(-5, 5, -22, -15.5), ground(15, 23, -6, 6)],
    plates: [
      { pos: v(0, 0, -19), half: PAD, link: 1 },
      { pos: v(-3, 0, 4), half: PAD, link: 2, toggle: true },
    ],
    doors: [{ center: v(17, 1.3, 0), size: v(0.4, 2.6, 12), plates: [0], link: 1 }],
    conveyors: [belt(5, 15, 0.5, 3.5, { x: -7, z: 0 }, [1], 2, true)],
    crumbles: tiles('z', 0, -6, 6),
  },
  {
    id: '9-2',
    name: '塔頂星門',
    hint: '風扇送你上高台，高台上的星門通往終點。點亮星門的壓力板，在碎石路的另一頭。',
    spawn: v(0, 0, 3),
    spawnYaw: 0,
    goal: v(25, 0, -3),
    maxEchoes: 2,
    echoSeconds: 8,
    blocks: [ground(-7, 7, -10, 6), ground(-7, 7, -18, -10, 7, 9, 'stone'), ground(-20, -15, -3, 3), ground(20, 30, -6, 5)],
    plates: [
      { pos: v(-5, 0, 3), half: PAD, link: 0 },
      { pos: v(-17.5, 0, 0), half: PAD, link: 3 },
    ],
    doors: [],
    fans: [{ pos: v(3, 0, -9.1), half: FAN, height: 7.5, plates: [0], link: 0 }],
    portals: [{ a: v(0, 7, -15), b: v(25, 0, 2), half: GATE, plates: [1], link: 3 }],
    crumbles: tiles('x', 0, -7, 5),
  },
  {
    id: '9-3',
    name: '反向的風',
    hint: '這台風扇是反的：壓力板被踩住時它就停。高台上的門卻要壓力板被踩住才開。先後順序很重要。',
    spawn: v(0, 0, 3),
    spawnYaw: 0,
    goal: v(3, 7, -17),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-6, 6, -10, 6), ground(-6, 6, -20, -10, 7, 9, 'stone')],
    plates: [{ pos: v(-4, 0, 3), half: PAD, link: 2 }],
    doors: [{ center: v(0, 8.3, -14), size: v(12, 2.6, 0.4), plates: [0], link: 2 }],
    fans: [{ pos: v(3, 0, -9.1), half: FAN, height: 7.5, plates: [0], link: 2, invert: true }],
  },
  {
    id: '9-4',
    name: '三人行',
    hint: '浮橋、星門、門，各需要一個人守著。三個回聲，加上你，四個人一起過關。',
    spawn: v(0, 0, 0),
    spawnYaw: 0,
    goal: v(20, 0, -31),
    maxEchoes: 3,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -6, 11), ground(-5, 5, -24, -16), ground(15, 25, -34, -16)],
    plates: [
      { pos: v(0, 0, 9), half: PAD, link: 2 },
      { pos: v(3, 0, -20), half: PAD, link: 3 },
      { pos: v(-3.5, 0, 5), half: PAD, link: 1 },
    ],
    doors: [{ center: v(20, 1.3, -26), size: v(10, 2.6, 0.4), plates: [2], link: 1 }],
    platforms: [
      { from: v(0, -0.25, -7.6), to: v(0, -0.25, -14.4), size: v(3, 0.5, 3), speed: 2.4, plates: [0], link: 2 },
    ],
    portals: [{ a: v(-3, 0, -21), b: v(20, 0, -19.5), half: GATE, plates: [1], link: 3 }],
  },
  {
    id: '9-5',
    name: '交會',
    hint: '輸送帶、碎石、風扇。一個回聲停下輸送帶，一個回聲走碎石去點亮風扇。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(3, 7, -30),
    maxEchoes: 2,
    echoSeconds: 10,
    blocks: [ground(-5, 5, -6, 7), ground(-6, 6, -26, -18), ground(-6, 6, -34, -26, 7, 9, 'stone'), ground(-18, -12.3, -25, -19)],
    plates: [
      { pos: v(3.5, 0, 4), half: PAD, link: 0 },
      { pos: v(-14.5, 0, -22), half: PAD, link: 3 },
    ],
    doors: [],
    conveyors: [belt(-1.5, 1.5, -18, -6, { x: 0, z: 7 }, [0], 0, true)],
    fans: [{ pos: v(3, 0, -25.1), half: FAN, height: 7.5, plates: [1], link: 3 }],
    crumbles: tiles('x', -22, -6, 4),
  },
];

const ISLAND_10: RawLevel[] = [
  {
    id: '10-1',
    name: '一秒星門',
    hint: '星門只亮一秒，自己踩完跑不過去。讓回聲替你點亮它，再去守住對岸的門。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(20, 0, -5),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-6, 6, -6, 7), ground(15, 25, -8, 5)],
    plates: [
      { pos: v(-4, 0, 4), half: PAD, link: 0, timer: 1 },
      { pos: v(4, 0, 4), half: PAD, link: 1 },
    ],
    doors: [{ center: v(20, 1.3, -2.5), size: v(10, 2.6, 0.4), plates: [1], link: 1 }],
    portals: [{ a: v(0, 0, -3), b: v(20, 0, 2), half: GATE, plates: [0], link: 0 }],
  },
  {
    id: '10-2',
    name: '碎石風塔',
    hint: '風扇跟著計時板，你自己踩、自己飛。塔頂的門，要有人走過碎石去守。',
    spawn: v(0, 0, 3),
    spawnYaw: 0,
    goal: v(3, 7, -16),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-7, 7, -10, 6), ground(-7, 7, -18, -10, 7, 9, 'stone'), ground(-20, -15, -3, 3)],
    plates: [
      { pos: v(-5, 0, 3), half: PAD, link: 0, timer: 5 },
      { pos: v(-17.5, 0, 0), half: PAD, link: 1 },
    ],
    doors: [{ center: v(0, 8.3, -13), size: v(14, 2.6, 0.4), plates: [1], link: 1 }],
    fans: [{ pos: v(3, 0, -9.1), half: FAN, height: 7.5, plates: [0], link: 0 }],
    crumbles: tiles('x', 0, -7, 5),
  },
  {
    id: '10-3',
    name: '停三秒',
    hint: '計時板讓輸送帶停三秒，自己踩完跑過去來不及。你先到輸送帶前面等著。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(0, 0, -24),
    maxEchoes: 1,
    echoSeconds: 8,
    blocks: [ground(-5, 5, -6, 7), ground(-6, 6, -27, -18)],
    plates: [
      { pos: v(3.5, 0, 4), half: PAD, link: 0, timer: 3 },
      { pos: v(-3.5, 0, 4), half: PAD, link: 1 },
    ],
    doors: [{ center: v(0, 1.3, -21), size: v(12, 2.6, 0.4), plates: [1], link: 1 }],
    conveyors: [belt(-1.5, 1.5, -18, -6, { x: 0, z: 7 }, [0], 0, true)],
  },
  {
    id: '10-4',
    name: '時間差',
    hint: '風扇在壓力板被踩住時就停，塔頂第一道門卻要它被踩住。第二道門跟著計時板。一個回聲，三個時機。',
    spawn: v(0, 0, 3),
    spawnYaw: 0,
    goal: v(3, 7, -22),
    maxEchoes: 1,
    echoSeconds: 10,
    blocks: [ground(-6, 6, -10, 6), ground(-6, 6, -25, -10, 7, 9, 'stone')],
    plates: [
      { pos: v(-4, 0, 3), half: PAD, link: 2 },
      { pos: v(4, 0, 3), half: PAD, link: 1, timer: 2 },
    ],
    doors: [
      { center: v(0, 8.3, -13), size: v(12, 2.6, 0.4), plates: [0], link: 2 },
      { center: v(0, 8.3, -18), size: v(12, 2.6, 0.4), plates: [1], link: 1 },
    ],
    fans: [{ pos: v(3, 0, -9.1), half: FAN, height: 7.5, plates: [0], link: 2, invert: true }],
  },
  {
    id: '10-5',
    name: '回聲之心',
    hint: '開關停下輸送帶，碎石那頭的壓力板點亮風扇，塔頂的星門只跟著計時板亮兩秒。兩個回聲，把學過的都用上。',
    spawn: v(0, 0, 4),
    spawnYaw: 0,
    goal: v(25, 0, -23),
    maxEchoes: 2,
    echoSeconds: 10,
    blocks: [
      ground(-5, 5, -6, 7),
      ground(-6, 6, -26, -18),
      ground(-6, 6, -34, -26, 7, 9, 'stone'),
      ground(-18, -12.3, -25, -19),
      ground(20, 30, -26, -14),
    ],
    plates: [
      { pos: v(3.5, 0, 4), half: PAD, link: 0, toggle: true },
      { pos: v(-14.5, 0, -22), half: PAD, link: 3 },
      { pos: v(4.5, 0, -20), half: PAD, link: 1, timer: 2 },
    ],
    doors: [],
    conveyors: [belt(-1.5, 1.5, -18, -6, { x: 0, z: 7 }, [0], 0, true)],
    fans: [{ pos: v(3, 0, -25.1), half: FAN, height: 7.5, plates: [1], link: 3 }],
    portals: [{ a: v(0, 7, -31), b: v(25, 0, -17), half: GATE, plates: [2], link: 1 }],
    crumbles: tiles('x', -22, -6, 4),
  },
];

export const LEVELS: LevelDef[] = [
  ...island(1, ISLAND_1), ...island(2, ISLAND_2), ...island(3, ISLAND_3), ...island(4, ISLAND_4), ...island(5, ISLAND_5),
  ...island(6, ISLAND_6),
  ...island(7, ISLAND_7),
  ...island(8, ISLAND_8),
  ...island(9, ISLAND_9),
  ...island(10, ISLAND_10),
];
