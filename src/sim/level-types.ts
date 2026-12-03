/**
 * MODULE: sim/level-types
 * Purpose: The declarative shape of a level (blocks, plates, doors, mechanisms).
 * Use case: Imported by the sim, the renderer, the island data and the custom-level compiler.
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
  /** A timed fan: blows for `cycle` seconds, rests for `cycle` seconds, from the start of each loop. */
  cycle?: number;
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
  /**
   * Echoes replay backwards: each starts where its recording ended and walks back to where it
   * began, then stands there. Crates are not supported on such levels.
   */
  reverseEchoes?: boolean;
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
