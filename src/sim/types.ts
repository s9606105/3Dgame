/**
 * MODULE: sim/types
 * Purpose: Plain data types shared by the simulation, renderer and tests.
 * Use case: Anything that crosses the sim → render boundary must be declared here,
 *           so the simulation never has to import Three.js.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** One tick of player intent, already converted to world space by the input layer. */
export interface InputFrame {
  /** World-space desired direction, length ≤ 1. */
  moveX: number;
  moveZ: number;
  /** Jump button held this tick (edge detection happens inside the sim). */
  jump: boolean;
  /** Grab / drop button held this tick (edge-detected like jump). Absent = not held. */
  grab?: boolean;
}

export const NO_INPUT: Readonly<InputFrame> = Object.freeze({ moveX: 0, moveZ: 0, jump: false, grab: false });

export type SimEventType =
  | 'jump'
  | 'bounce'
  | 'fanOn'
  | 'teleport'
  | 'crumble'
  | 'fanOff'
  | 'land'
  | 'platePress'
  | 'plateRelease'
  | 'doorOpen'
  | 'doorClose'
  | 'recordStart'
  | 'recordEnd'
  | 'recordCancel'
  | 'rewind'
  | 'echoFull'
  | 'echoDelete'
  | 'fall'
  | 'grab'
  | 'drop'
  | 'grabDeny'
  | 'complete';

export interface SimEvent {
  type: SimEventType;
  /** World position the event happened at (for spatial audio / particles). */
  at?: Vec3;
  /** Plate / door index, when relevant. */
  index?: number;
}

export interface ActorPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Horizontal speed in m/s, drives walk animation. */
  speed: number;
  grounded: boolean;
  /** Index of the box carried overhead, or -1 / absent for none. */
  held?: number;
}

export interface EchoView extends ActorPose {
  /** True while the echo is still replaying its recording, false once frozen. */
  playing: boolean;
  /** 0..1 progress through its recording. */
  progress: number;
  /** Plays its recording backwards (reverse-echo levels). */
  reverse: boolean;
}

export interface BodyView {
  x: number;
  y: number;
  z: number;
}

export interface BoxView extends BodyView {
  /** Being carried by the player or an echo. */
  held: boolean;
}

/** Everything the renderer needs for one tick. Plain data, safe to keep two of. */
export interface Snapshot {
  tick: number;
  /** Increments on every rewind: the renderer must not interpolate across epochs. */
  epoch: number;
  player: ActorPose & { vy: number };
  echoes: EchoView[];
  boxes: BoxView[];
  doors: { y: number; open: number }[];
  platforms: BodyView[];
  plates: boolean[];
  /** Per plate: remaining fraction of a timer plate's countdown (0 when idle or weighted). */
  plateTimers: number[];
  /** Per fan: blowing this tick. */
  fans: boolean[];
  /** Per portal pair: working this tick. */
  portals: boolean[];
  /** Per crumbling tile: 0 intact, (0,1) shaking, then its drop in metres as a negative y offset. */
  crumbles: { shake: number; drop: number }[];
  /** Per conveyor: running this tick. */
  conveyors: boolean[];
  recording: { progress: number; secondsLeft: number } | null;
  status: 'playing' | 'complete';
}
