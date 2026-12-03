/**
 * MODULE: sim/custom
 * Purpose: Player-made levels: a small grid format, its URL codec, and compilation to a LevelDef.
 * Use case: The level editor writes a CustomLevel; `#L=<code>` links carry it; the sim plays the
 *           compiled LevelDef exactly like a built-in level.
 *
 * Why a grid: it keeps links short (a 14×14 map deflates to ~100 bytes), makes every level
 * buildable on a phone, and means the decoder can validate the whole thing with simple bounds.
 * No server or database is involved: the level lives entirely in the link.
 */

import type { BlockDef, LevelDef, PlateDef } from './levels';
import { fromBase64Url, pipe, toBase64Url } from './replay';
import type { Vec3 } from './types';

export const GRID = 14;
export const CELL = 2;
export const LINKS = 4;
export const MAX_ECHOES = 3;
export const NAME_MAX = 20;
export const HINT_MAX = 60;
const MAX_OBJS = 80;
const MAX_CODE = 8000;
const MAX_JSON = 16000;

/** Terrain per cell. Heights: floor 0, step 1.2 (jumpable), cliff 2.4 (needs an echo), tower 7 (needs a fan). */
export const enum Tile {
  Empty = 0,
  Floor = 1,
  Step = 2,
  Cliff = 3,
  Tower = 4,
  Crumble = 5,
}
export const TILE_COUNT = 6;
export const TILE_TOP = [0, 0, 1.2, 2.4, 7, 0] as const;

export type ObjKind = 'spawn' | 'goal' | 'plate' | 'switch' | 'timer' | 'door' | 'idoor' | 'fan' | 'pad' | 'portal' | 'box' | 'belt' | 'lift' | 'tfan';
/** Append-only: shared level links store the kind by name, so names must never change. */
export const OBJ_KINDS: readonly ObjKind[] = ['spawn', 'goal', 'plate', 'switch', 'timer', 'door', 'idoor', 'fan', 'pad', 'portal', 'box', 'belt', 'lift', 'tfan'];
/** Kinds whose behaviour depends on a colour group. */
export const LINKED: ReadonlySet<ObjKind> = new Set(['plate', 'switch', 'timer', 'door', 'idoor', 'fan', 'portal', 'belt', 'lift', 'tfan']);
/** Kinds that keep a direction: doors 0–1 (across / along), belts 0–3 (far, right, near, left). */
const MAX_R: Partial<Record<ObjKind, number>> = { door: 1, idoor: 1, belt: 3 };

export interface CustomObj {
  k: ObjKind;
  x: number;
  z: number;
  /** Colour group 0..3. Every mechanism listens to all plates of its colour (all must be pressed). */
  c: number;
  /** Doors: 0 = spans left-right (blocks forward travel), 1 = spans forward-back.
   *  Belts: the way they carry you, 0 = toward the far side (up on the map), then clockwise. */
  r: number;
}

export interface CustomLevel {
  v: 1;
  name: string;
  hint: string;
  echoes: number;
  /** GRID*GRID tiles, row-major, row 0 = the far side (−z). */
  tiles: number[];
  objs: CustomObj[];
}

export const TIMER_SECONDS = 3;
const FAN_HEIGHT = 7.5;
const PAD_POWER = 14;
const PAD_HALF = { x: 0.8, z: 0.8 };
const GATE_HALF = { x: 0.9, z: 0.9 };
export const BELT_SPEED = 3;
/** A lift rises one cliff (2.4 m) and back. */
export const LIFT_RISE = 2.4;
const LIFT_SPEED = 1.6;
/** A timed fan blows this long, then rests this long. */
export const TFAN_SECONDS = 3;
const BELT_DIRS = [
  { x: 0, z: -BELT_SPEED },
  { x: BELT_SPEED, z: 0 },
  { x: 0, z: BELT_SPEED },
  { x: -BELT_SPEED, z: 0 },
] as const;

export function emptyLevel(): CustomLevel {
  const tiles = new Array<number>(GRID * GRID).fill(Tile.Empty);
  // A starter strip so a new map is playable immediately.
  for (let z = 2; z < GRID - 1; z++) for (let x = 5; x < 9; x++) tiles[z * GRID + x] = Tile.Floor;
  return {
    v: 1,
    name: '我的關卡',
    hint: '',
    echoes: 1,
    tiles,
    objs: [
      { k: 'spawn', x: 7, z: GRID - 3, c: 0, r: 0 },
      { k: 'goal', x: 7, z: 3, c: 0, r: 0 },
    ],
  };
}

/** World-space centre of a cell's top surface. */
export function cellCenter(x: number, z: number, tiles: readonly number[]): Vec3 {
  return { x: (x - GRID / 2 + 0.5) * CELL, y: TILE_TOP[tiles[z * GRID + x] ?? 0] ?? 0, z: (z - GRID / 2 + 0.5) * CELL };
}

/**
 * Problems that stop a level from being played. Empty array = playable.
 * @param {CustomLevel} lv
 * @return {string[]} Human-readable (Traditional Chinese) messages.
 * Time: O(objs)
 */
export function problems(lv: CustomLevel): string[] {
  const out: string[] = [];
  const spawn = lv.objs.filter((o) => o.k === 'spawn');
  const goal = lv.objs.filter((o) => o.k === 'goal');
  if (spawn.length !== 1) out.push('需要剛好一個起點');
  if (goal.length !== 1) out.push('需要剛好一個終點');
  for (const o of lv.objs) {
    const t = lv.tiles[o.z * GRID + o.x];
    if (t === Tile.Empty) out.push('有物件放在空中，請先鋪地面');
    else if (t === Tile.Crumble) out.push('碎石上不能放物件');
    if (out.length > 4) break;
  }
  for (let c = 0; c < LINKS; c++) {
    const n = lv.objs.filter((o) => o.k === 'portal' && o.c === c).length;
    if (n === 1) out.push('星門要成對（同顏色放兩個）');
  }
  return [...new Set(out)];
}

/**
 * Turns a (validated) custom level into a LevelDef the sim and renderer understand.
 * Adjacent cells of the same terrain in a row are merged into one block to keep the
 * physics world and draw calls small.
 * @param {CustomLevel} lv
 * @return {LevelDef}
 * Time: O(GRID² + objs²) — objs is capped at 80.
 */
export function compile(lv: CustomLevel): LevelDef {
  const blocks: BlockDef[] = [];
  const crumbles: LevelDef['crumbles'] = [];
  const half = (GRID / 2) * CELL;
  for (let z = 0; z < GRID; z++) {
    let x = 0;
    while (x < GRID) {
      const t = lv.tiles[z * GRID + x]!;
      if (t === Tile.Empty) {
        x++;
        continue;
      }
      if (t === Tile.Crumble) {
        const c = cellCenter(x, z, lv.tiles);
        crumbles.push({ center: { x: c.x, y: -0.3, z: c.z }, size: { x: CELL - 0.1, y: 0.6, z: CELL - 0.1 } });
        x++;
        continue;
      }
      let end = x + 1;
      while (end < GRID && lv.tiles[z * GRID + end] === t) end++;
      const top = TILE_TOP[t as Tile];
      const depth = top + 2;
      const x0 = x * CELL - half;
      const x1 = end * CELL - half;
      const z0 = z * CELL - half;
      blocks.push({
        center: { x: (x0 + x1) / 2, y: top - depth / 2, z: z0 + CELL / 2 },
        size: { x: x1 - x0, y: depth, z: CELL },
        style: t === Tile.Floor ? 'ground' : t === Tile.Step ? 'ledge' : 'stone',
      });
      x = end;
    }
  }

  const at = (o: CustomObj) => cellCenter(o.x, o.z, lv.tiles);
  const plates: PlateDef[] = [];
  for (const o of lv.objs) {
    if (o.k !== 'plate' && o.k !== 'switch' && o.k !== 'timer') continue;
    plates.push({
      pos: at(o),
      half: PAD_HALF,
      link: o.c,
      ...(o.k === 'switch' ? { toggle: true } : {}),
      ...(o.k === 'timer' ? { timer: TIMER_SECONDS } : {}),
    });
  }
  const byLink = (c: number) => plates.flatMap((p, i) => (p.link === c ? [i] : []));

  const doors: LevelDef['doors'] = [];
  const fans: LevelDef['fans'] = [];
  const pads: LevelDef['pads'] = [];
  const portals: LevelDef['portals'] = [];
  const boxes: LevelDef['boxes'] = [];
  const conveyors: LevelDef['conveyors'] = [];
  const platforms: LevelDef['platforms'] = [];
  const pending = new Map<number, Vec3>();
  for (const o of lv.objs) {
    const p = at(o);
    switch (o.k) {
      case 'door':
      case 'idoor':
        doors.push({
          center: { x: p.x, y: p.y + 1.3, z: p.z },
          size: o.r === 0 ? { x: CELL, y: 2.6, z: 0.4 } : { x: 0.4, y: 2.6, z: CELL },
          plates: byLink(o.c),
          link: o.c,
          ...(o.k === 'idoor' ? { invert: true } : {}),
        });
        break;
      case 'fan':
      case 'tfan':
        fans.push({ pos: p, half: { x: 0.9, z: 0.9 }, height: FAN_HEIGHT, plates: byLink(o.c), link: o.c, ...(o.k === 'tfan' ? { cycle: TFAN_SECONDS } : {}) });
        break;
      case 'belt':
        // 6 cm proud of the floor, so the ground ray under the player hits the belt, not the tile.
        conveyors.push({
          center: { x: p.x, y: p.y + 0.06 - 0.25, z: p.z },
          size: { x: CELL - 0.1, y: 0.5, z: CELL - 0.1 },
          vel: BELT_DIRS[o.r % 4]!,
          plates: byLink(o.c),
          link: o.c,
        });
        break;
      case 'lift':
        platforms.push({
          from: { x: p.x, y: p.y + 0.02 - 0.2, z: p.z },
          to: { x: p.x, y: p.y + LIFT_RISE + 0.02 - 0.2, z: p.z },
          size: { x: CELL - 0.2, y: 0.4, z: CELL - 0.2 },
          speed: LIFT_SPEED,
          plates: byLink(o.c),
          link: o.c,
        });
        break;
      case 'pad':
        pads.push({ pos: p, half: PAD_HALF, power: PAD_POWER });
        break;
      case 'box':
        boxes.push({ center: { x: p.x, y: p.y + 0.5, z: p.z }, size: 1 });
        break;
      case 'portal': {
        const a = pending.get(o.c);
        if (a) {
          portals.push({ a, b: p, half: GATE_HALF, plates: byLink(o.c), link: o.c });
          pending.delete(o.c);
        } else pending.set(o.c, p);
        break;
      }
    }
  }

  const spawnObj = lv.objs.find((o) => o.k === 'spawn');
  const goalObj = lv.objs.find((o) => o.k === 'goal');
  const spawn = spawnObj ? at(spawnObj) : { x: 0, y: 0, z: 0 };
  const goal = goalObj ? at(goalObj) : { x: 0, y: 0, z: -4 };
  return {
    id: 'custom',
    island: 0,
    name: lv.name || '自訂關卡',
    hint: lv.hint || '玩家自製的關卡。按 R 錄製回聲，一起想辦法到終點。',
    spawn,
    spawnYaw: 0,
    goal,
    maxEchoes: lv.echoes,
    echoSeconds: 8,
    blocks,
    plates,
    doors,
    platforms,
    boxes,
    pads,
    fans,
    portals,
    crumbles,
    conveyors,
  };
}

/**
 * Packs a custom level into a URL-safe string (JSON → deflate → base64url).
 * @param {CustomLevel} lv
 * @return {Promise<string>}
 */
export async function encodeLevel(lv: CustomLevel): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(sanitize(lv)));
  return toBase64Url(await pipe(json, new CompressionStream('deflate-raw'), MAX_JSON));
}

/**
 * Inverse of encodeLevel. Throws on anything malformed or oversized; every field is
 * re-validated, so a hand-crafted link cannot smuggle odd values into the sim.
 * @param {string} code Untrusted.
 * @return {Promise<CustomLevel>}
 */
export async function decodeLevel(code: string): Promise<CustomLevel> {
  if (code.length > MAX_CODE) throw new Error('level: too large');
  const raw = await pipe(fromBase64Url(code), new DecompressionStream('deflate-raw'), MAX_JSON);
  return parseLevel(JSON.parse(new TextDecoder().decode(raw)) as unknown);
}

const isInt = (n: unknown, lo: number, hi: number): n is number => Number.isInteger(n) && (n as number) >= lo && (n as number) <= hi;

/**
 * Strict structural validation of untrusted data.
 * @param {unknown} d
 * @return {CustomLevel}
 */
export function parseLevel(d: unknown): CustomLevel {
  if (typeof d !== 'object' || d === null) throw new Error('level: not an object');
  const o = d as Record<string, unknown>;
  if (o.v !== 1) throw new Error('level: unknown version');
  if (typeof o.name !== 'string' || typeof (o.hint ?? '') !== 'string') throw new Error('level: bad text');
  if (!isInt(o.echoes, 0, MAX_ECHOES)) throw new Error('level: bad echoes');
  if (!Array.isArray(o.tiles) || o.tiles.length !== GRID * GRID || !o.tiles.every((t) => isInt(t, 0, TILE_COUNT - 1))) {
    throw new Error('level: bad tiles');
  }
  if (!Array.isArray(o.objs) || o.objs.length > MAX_OBJS) throw new Error('level: bad objects');
  const seen = new Set<number>();
  const objs: CustomObj[] = o.objs.map((x: unknown) => {
    const q = x as Record<string, unknown>;
    if (typeof q !== 'object' || q === null) throw new Error('level: bad object');
    if (!OBJ_KINDS.includes(q.k as ObjKind)) throw new Error('level: bad kind');
    if (!isInt(q.x, 0, GRID - 1) || !isInt(q.z, 0, GRID - 1) || !isInt(q.c ?? 0, 0, LINKS - 1) || !isInt(q.r ?? 0, 0, 3)) {
      throw new Error('level: bad object fields');
    }
    const cell = (q.z as number) * GRID + (q.x as number);
    if (seen.has(cell)) throw new Error('level: overlapping objects');
    seen.add(cell);
    return { k: q.k as ObjKind, x: q.x as number, z: q.z as number, c: (q.c ?? 0) as number, r: (q.r ?? 0) as number };
  });
  return sanitize({ v: 1, name: o.name, hint: (o.hint ?? '') as string, echoes: o.echoes, tiles: o.tiles as number[], objs });
}

/** Trims text fields; drops unused fields so links stay short. */
function sanitize(lv: CustomLevel): CustomLevel {
  const clean = (s: string, n: number) => [...s.replace(/[\u0000-\u001f]/g, '').trim()].slice(0, n).join('');
  return {
    v: 1,
    name: clean(lv.name, NAME_MAX),
    hint: clean(lv.hint, HINT_MAX),
    echoes: lv.echoes,
    tiles: [...lv.tiles],
    objs: lv.objs.map((o) => ({ k: o.k, x: o.x, z: o.z, c: LINKED.has(o.k) ? o.c : 0, r: Math.min(o.r, MAX_R[o.k] ?? 0) })),
  };
}
