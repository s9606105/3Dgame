/**
 * MODULE: sim/islands/kit
 * Purpose: Small builders shared by the hand-made island files (ground slabs, tile rows, belts).
 * Use case: `import { ground, v, ... } from './kit'` in an island file.
 */

import type {
  BlockDef,
  BlockStyle,
  BoxDef,
  ConveyorDef,
  CrumbleDef,
  FanDef,
  LevelDef,
  PadDef,
  PlatformDef,
  PortalDef,
} from '../level-types';
import type { Vec3 } from '../types';

export const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** Ground slab whose top face is at `top`, spanning [x0,x1] × [z0,z1]. */
export function ground(x0: number, x1: number, z0: number, z1: number, top = 0, depth = 2, style: BlockStyle = 'ground'): BlockDef {
  return {
    center: v((x0 + x1) / 2, top - depth / 2, (z0 + z1) / 2),
    size: v(x1 - x0, depth, z1 - z0),
    style,
  };
}

/** A level as written in an island file: mechanism lists are optional. */
export type RawLevel = Omit<LevelDef, 'island' | 'pads' | 'fans' | 'portals' | 'boxes' | 'platforms' | 'crumbles' | 'conveyors'> & {
  crumbles?: CrumbleDef[];
  conveyors?: ConveyorDef[];
  pads?: PadDef[];
  fans?: FanDef[];
  portals?: PortalDef[];
  boxes?: BoxDef[];
  platforms?: PlatformDef[];
};

export const island = (n: number, levels: RawLevel[]): LevelDef[] =>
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

export const PAD = { x: 0.8, z: 0.8 };
export const GATE = { x: 0.9, z: 0.9 };
export const FAN = { x: 0.9, z: 0.9 };

export const corridor = (z0: number, z1: number) => ground(-1.5, 1.5, z1, z0);

export function tiles(axis: 'z' | 'x', across: number, from: number, n: number): CrumbleDef[] {
  return Array.from({ length: n }, (_, k) => {
    const along = from - 0.8 - k * 1.6;
    return axis === 'z'
      ? { center: v(across, -0.3, along), size: v(2.4, 0.6, 1.5) }
      : { center: v(along, -0.3, across), size: v(1.5, 0.6, 2.4) };
  });
}


export function belt(x0: number, x1: number, z0: number, z1: number, vel: { x: number; z: number }, plates: number[], link: number, invert = false): ConveyorDef {
  return { center: v((x0 + x1) / 2, -0.25, (z0 + z1) / 2), size: v(x1 - x0, 0.5, z1 - z0), vel, plates, link, invert };
}

